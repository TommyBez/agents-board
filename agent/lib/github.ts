import { getToken } from '@vercel/connect'
import { z } from 'zod'

import type { PublicationFile } from '../../lib/dev-agent/git-files'
import type { Publication } from '../../lib/dev-agent/publications'
import { BASE_BRANCH, GITHUB_CONNECTOR, REPOSITORY, REPOSITORY_SLUG, publicationBranch } from '../../lib/dev-agent/repository'

const API = 'https://api.github.com'
const TIMEOUT_MS = 20_000

const token = async (): Promise<string> =>
  await getToken(GITHUB_CONNECTOR, {
    subject: { type: 'app' },
    authorizationDetails: [
      {
        type: 'github_app_installation',
        org: REPOSITORY.owner,
        repositories: [REPOSITORY.name],
        permissions: ['contents:write', 'pull_requests:write'],
      },
    ],
  })

const request = async (auth: string, method: string, path: string, body?: unknown): Promise<unknown> => {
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
    throw new Error(`GitHub ${method} ${path.split('?')[0]} answered ${response.status}: ${detail.slice(0, 200)}`)
  }
  return await response.json()
}

const objectSchema = z.object({ sha: z.string() })
const comparisonSchema = z.object({ status: z.string() })
const commitSchema = z.object({ tree: objectSchema })
const pullSchema = z.object({ html_url: z.string(), number: z.number() })

type CommitInput = Pick<Publication, 'base' | 'title'> & { readonly files: readonly PublicationFile[] }

interface Published {
  readonly url: string
  readonly number: number
  readonly branch: string
}

interface TreeEntry {
  path: string
  mode: string
  type: 'blob'
  sha: string | null
}

const treeEntry = async (auth: string, file: PublicationFile): Promise<TreeEntry> => {
  if (file.status === 'D') {
    return { path: file.path, mode: '100644', type: 'blob', sha: null }
  }
  const blob = objectSchema.parse(
    await request(auth, 'POST', '/git/blobs', { content: Buffer.from(file.content).toString('base64'), encoding: 'base64' })
  )
  if (blob.sha !== file.sha) {
    throw new Error(`GitHub stored ${file.path} as ${blob.sha}, expected ${file.sha}`)
  }
  return { path: file.path, mode: file.mode, type: 'blob', sha: blob.sha }
}

export const uploadCommit = async (input: CommitInput): Promise<string> => {
  const auth = await token()

  const comparison = comparisonSchema.parse(await request(auth, 'GET', `/compare/${input.base}...${BASE_BRANCH}`))
  if (comparison.status !== 'ahead' && comparison.status !== 'identical') {
    throw new Error(`base ${input.base} is not on ${BASE_BRANCH}`)
  }
  const baseCommit = commitSchema.parse(await request(auth, 'GET', `/git/commits/${input.base}`))

  const tree = await Array.fromAsync(input.files, async (file) => await treeEntry(auth, file))
  const newTree = objectSchema.parse(await request(auth, 'POST', '/git/trees', { base_tree: baseCommit.tree.sha, tree }))
  const commit = objectSchema.parse(
    await request(auth, 'POST', '/git/commits', {
      message: input.title,
      tree: newTree.sha,
      parents: [input.base],
      author: { name: 'Dev (T-Board)', email: 'dev-agent@users.noreply.github.com' },
    })
  )
  return commit.sha
}

const publishedAs = (pull: z.infer<typeof pullSchema>, branch: string): Published => ({ url: pull.html_url, number: pull.number, branch })

export const openDraftPullRequest = async (
  publication: Pick<Publication, 'id' | 'title' | 'body'>,
  commitSha: string
): Promise<Published> => {
  const branch = publicationBranch(publication.id)
  const auth = await token()
  await request(auth, 'POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commitSha })
  const pull = pullSchema.parse(
    await request(auth, 'POST', '/pulls', {
      title: publication.title,
      body: publication.body,
      head: branch,
      base: BASE_BRANCH,
      draft: true,
      maintainer_can_modify: false,
    })
  )
  return publishedAs(pull, branch)
}

export const findPullRequest = async (id: string): Promise<Published | null> => {
  const branch = publicationBranch(id)
  const query = new URLSearchParams({ head: `${REPOSITORY.owner}:${branch}`, state: 'all' })
  const pulls = z.array(pullSchema).parse(await request(await token(), 'GET', `/pulls?${query}`))
  const pull = pulls.at(0)
  return pull ? publishedAs(pull, branch) : null
}
