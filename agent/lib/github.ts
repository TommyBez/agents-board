// Only the server obtains write credentials. The sandbox has a separate, read-only Connect lease.
import { getToken } from '@vercel/connect'
import { isGitObjectId, type PublicationFile } from '../../lib/dev-agent/git-files'
import type { Publication } from '../../lib/dev-agent/publications'
import { BASE_BRANCH, GITHUB_CONNECTOR, REPOSITORY, REPOSITORY_SLUG, publicationBranch } from '../../lib/dev-agent/repository'

const API = 'https://api.github.com'
const TIMEOUT_MS = 20_000

class GitHubError extends Error {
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
  const response = await fetch(`${API}/repos/${REPOSITORY_SLUG}${path}`, {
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

type PublishInput = Pick<Publication, 'id' | 'base' | 'title' | 'body'> & { readonly files: readonly PublicationFile[] }

interface Published {
  readonly url: string
  readonly number: number
  readonly branch: string
}

export async function publishDraftPullRequest(input: PublishInput): Promise<Published> {
  if (!isGitObjectId(input.base)) throw new Error('bad base commit')
  if (!input.files.length) throw new Error('no files to publish')
  const branch = publicationBranch(input.id)
  const auth = await token()

  // The target may have advanced during approval, but the reviewed base must still be its ancestor.
  const comparison = await call<{ status: string }>(auth, 'GET', `/compare/${input.base}...${BASE_BRANCH}`)
  if (comparison.status !== 'ahead' && comparison.status !== 'identical') throw new Error(`base ${input.base} is not on ${BASE_BRANCH}`)
  const baseCommit = await call<{ tree: { sha: string } }>(auth, 'GET', `/git/commits/${input.base}`)

  const tree: { path: string; mode: string; type: 'blob'; sha: string | null }[] = []
  for (const file of input.files) {
    if (file.status === 'D') {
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
    parents: [input.base],
    author: { name: 'Dev (Bacheca)', email: 'dev-agent@users.noreply.github.com' },
  })
  try {
    await call(auth, 'POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit.sha })
  } catch (error) {
    if (error instanceof GitHubError && error.status === 422) throw new Error(`il branch ${branch} esiste già: prepara una nuova pubblicazione`)
    throw error
  }
  const pull = await call<{ html_url: string; number: number }>(auth, 'POST', '/pulls', {
    title: input.title,
    body: input.body,
    head: branch,
    base: BASE_BRANCH,
    draft: true,
    maintainer_can_modify: false,
  })
  return { url: pull.html_url, number: pull.number, branch }
}
