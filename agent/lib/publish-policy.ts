// What Dev may publish to GitHub, checked on the server, never in the sandbox. No imports, so the
// node:test suite next to this file covers every rule.
//
// The sandbox, its git and the repository's own code are not trusted: they could be told by a
// prompt-injected file to do anything. So the GitHub credential never enters the sandbox. The agent
// server reads the changed files out of it, checks them here, shows the administrator the exact list
// and its digest for approval in the thread, and writes them itself with fixed REST calls: one
// repository, a `dev-agent/*` branch, a draft pull request into main. Nothing else is reachable.

export const REPOSITORY = { owner: 'TommyBez', name: 'slack-for-agents' } as const
export const BASE_BRANCH = 'main'

export const LIMITS = { files: 300, fileBytes: 2 * 1024 * 1024, totalBytes: 20 * 1024 * 1024, title: 200, body: 20_000 } as const

/** One changed file, as `git diff --raw` names it and the server read it. */
export interface ChangedFile {
  readonly path: string
  /** `100644` or `100755`; null when the file is deleted. */
  readonly mode: '100644' | '100755' | null
  /** The git blob ID (SHA-1) of the new content; null when deleted. */
  readonly sha: string | null
}

export type Verdict<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string }

const SHA = /^[0-9a-f]{40}$/
const ZERO = '0'.repeat(40)

/** `dev-agent/<id>`: lowercase letters, digits, dots, dashes and underscores, one segment. */
export function isAgentBranch(branch: string): boolean {
  return /^dev-agent\/[a-z0-9][a-z0-9._-]{0,62}$/.test(branch) && !branch.includes('..') && !branch.endsWith('.lock') && !branch.endsWith('.')
}

/**
 * A path Dev may write. Relative, normalized, no `.git` anywhere (hooks, config), and nothing that runs
 * with the repository's secrets on GitHub (`.github/workflows`, `.github/actions`).
 */
export function isPublishablePath(path: string): boolean {
  if (!path || path.length > 400 || path.startsWith('/') || path.endsWith('/')) return false
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return false
  const segments = path.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..' || segment.toLowerCase() === '.git')) return false
  const lower = path.toLowerCase()
  if (lower.startsWith('.github/workflows/') || lower.startsWith('.github/actions/')) return false
  return true
}

/**
 * Parses `git diff --cached --raw -z --no-renames --no-abbrev <base>` output: `:<old mode> <new mode>
 * <old sha> <new sha> <status>\0<path>\0` per file. Only plain files are allowed: no symlinks, no
 * submodules, no type changes.
 */
export function parseRawDiff(raw: string): Verdict<ChangedFile[]> {
  const parts = raw.split('\0')
  if (parts.at(-1) === '') parts.pop()
  if (parts.length % 2 !== 0) return { ok: false, reason: 'unexpected diff output' }
  const files: ChangedFile[] = []
  for (let i = 0; i < parts.length; i += 2) {
    const header = /^:(\d{6}) (\d{6}) ([0-9a-f]{40}) ([0-9a-f]{40}) ([AMD])$/.exec(parts[i])
    const path = parts[i + 1]
    if (!header) return { ok: false, reason: `unsupported change ${JSON.stringify(parts[i].slice(0, 80))}` }
    if (!isPublishablePath(path)) return { ok: false, reason: `path not allowed: ${JSON.stringify(path.slice(0, 200))}` }
    const [, , newMode, , newSha, status] = header
    if (status === 'D') {
      if (newMode !== '000000' || newSha !== ZERO) return { ok: false, reason: `unexpected deletion of ${path}` }
      files.push({ path, mode: null, sha: null })
      continue
    }
    if (newMode !== '100644' && newMode !== '100755') return { ok: false, reason: `only regular files can be published (${path} is ${newMode})` }
    if (!SHA.test(newSha) || newSha === ZERO) return { ok: false, reason: `bad blob for ${path}` }
    files.push({ path, mode: newMode, sha: newSha })
  }
  if (files.length === 0) return { ok: false, reason: 'no changes to publish' }
  if (files.length > LIMITS.files) return { ok: false, reason: `too many files (${files.length} > ${LIMITS.files})` }
  if (new Set(files.map((file) => file.path)).size !== files.length) return { ok: false, reason: 'duplicate paths' }
  return { ok: true, value: files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) }
}

/** The git blob ID of `content`, to check the bytes read are the bytes git staged. */
export async function blobSha(content: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(`blob ${content.byteLength}\0`)
  const data = new Uint8Array(header.byteLength + content.byteLength)
  data.set(header)
  data.set(content, header.byteLength)
  const digest = await crypto.subtle.digest('SHA-1', data)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** What the administrator approves: the base commit and every file's path, mode and blob, hashed. */
export async function changeDigest(base: string, files: readonly ChangedFile[]): Promise<string> {
  const lines = [`base ${base}`, ...files.map((file) => `${file.mode ?? 'deleted'} ${file.sha ?? '-'} ${file.path}`)]
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(lines.join('\n')))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 16)
}

export function isCommitSha(value: string): boolean {
  return SHA.test(value)
}

/** One line per file for the approval prompt and the tool's answer. */
export function describeFiles(files: readonly ChangedFile[]): string[] {
  return files.map((file) => `${file.mode ? (file.mode === '100755' ? 'M+x' : 'M') : 'D'} ${file.path}`)
}
