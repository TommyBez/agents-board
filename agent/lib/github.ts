// The only GitHub writes Dev can make, built here on the agent server with a short-lived Vercel
// Connect token that never enters a sandbox: blobs, one tree, one commit, a `dev-agent/*` branch moved
// forward only, and a draft pull request into main, all on one repository. No generic API access, no
// merge, no other branch. See lib/publish-policy.ts for what may be published.
import { getToken } from '@vercel/connect'
import { BASE_BRANCH, REPOSITORY, isAgentBranch, isCommitSha, type ChangedFile } from './publish-policy'

const API = 'https://api.github.com'
const TIMEOUT_MS = 20_000

export const GITHUB_CONNECTOR = process.env.DEV_AGENT_GITHUB_CONNECTOR?.trim() || 'github/bacheca-dev'

export class GitHubError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'GitHubError'
  }
}

async function token(): Promise<string> {
  return getToken(GITHUB_CONNECTOR, {
    subject: { type: 'app' },
    authorizationDetails: [
      { type: 'github_app_installation', org: REPOSITORY.owner, repositories: [REPOSITORY.name], permissions: ['contents:write', 'pull_requests:write'] },
    ],
  })
}

async function call<T>(auth: string, method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}/repos/${REPOSITORY.owner}/${REPOSITORY.name}${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${auth}`,
      'x-github-api-version': '2022-11-28',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new GitHubError(response.status, `GitHub ${method} ${path.split('?')[0]} answered ${response.status}: ${detail.slice(0, 200)}`)
  }
  return (await response.json()) as T
}

export interface PublishInput {
  readonly base: string
  readonly branch: string
  readonly title: string
  readonly body: string
  readonly files: readonly (ChangedFile & { readonly content: Uint8Array | null })[]
}

export interface Published {
  readonly url: string
  readonly number: number
  readonly commit: string
  readonly created: boolean
}

export async function publishDraftPullRequest(input: PublishInput): Promise<Published> {
  if (!isAgentBranch(input.branch)) throw new Error(`branch must be dev-agent/<id>, not ${input.branch}`)
  if (!isCommitSha(input.base)) throw new Error('bad base commit')
  const auth = await token()

  // The base must be a commit of main: the change is reviewed against what main had.
  const comparison = await call<{ status: string }>(auth, 'GET', `/compare/${input.base}...${BASE_BRANCH}`)
  if (comparison.status !== 'ahead' && comparison.status !== 'identical') throw new Error(`base ${input.base} is not on ${BASE_BRANCH}`)
  const baseCommit = await call<{ tree: { sha: string } }>(auth, 'GET', `/git/commits/${input.base}`)

  // An existing dev-agent branch only moves forward: the new commit sits on top of its tip.
  let parent = input.base
  let exists = false
  try {
    const ref = await call<{ object: { sha: string; type: string } }>(auth, 'GET', `/git/ref/heads/${input.branch}`)
    if (ref.object.type !== 'commit') throw new Error(`${input.branch} is not a branch`)
    parent = ref.object.sha
    exists = true
  } catch (error) {
    if (!(error instanceof GitHubError && error.status === 404)) throw error
  }

  const tree: { path: string; mode: string; type: 'blob'; sha: string | null }[] = []
  for (const file of input.files) {
    if (!file.sha || !file.content || !file.mode) {
      tree.push({ path: file.path, mode: '100644', type: 'blob', sha: null })
      continue
    }
    const blob = await call<{ sha: string }>(auth, 'POST', '/git/blobs', { content: Buffer.from(file.content).toString('base64'), encoding: 'base64' })
    if (blob.sha !== file.sha) throw new Error(`GitHub stored ${file.path} as ${blob.sha}, expected ${file.sha}`)
    tree.push({ path: file.path, mode: file.mode, type: 'blob', sha: blob.sha })
  }
  const newTree = await call<{ sha: string }>(auth, 'POST', '/git/trees', { base_tree: baseCommit.tree.sha, tree })
  const commit = await call<{ sha: string }>(auth, 'POST', '/git/commits', {
    message: input.title,
    tree: newTree.sha,
    parents: [parent],
    author: { name: 'Dev (Bacheca)', email: 'dev-agent@users.noreply.github.com' },
  })
  if (exists) await call(auth, 'PATCH', `/git/refs/heads/${input.branch}`, { sha: commit.sha, force: false })
  else await call(auth, 'POST', '/git/refs', { ref: `refs/heads/${input.branch}`, sha: commit.sha })

  const open = await call<{ html_url: string; number: number }[]>(
    auth,
    'GET',
    `/pulls?state=open&base=${BASE_BRANCH}&head=${encodeURIComponent(`${REPOSITORY.owner}:${input.branch}`)}`,
  )
  if (open[0]) return { url: open[0].html_url, number: open[0].number, commit: commit.sha, created: false }
  const pull = await call<{ html_url: string; number: number }>(auth, 'POST', '/pulls', {
    title: input.title,
    body: input.body,
    head: input.branch,
    base: BASE_BRANCH,
    draft: true,
    maintainer_can_modify: false,
  })
  return { url: pull.html_url, number: pull.number, commit: commit.sha, created: true }
}
