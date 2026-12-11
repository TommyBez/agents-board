import { isGitObjectId, isRegularMode, type ChangedFile } from '../../lib/dev-agent/publications'

export const LIMITS = { files: 300, fileBytes: 2 * 1024 * 1024, totalBytes: 20 * 1024 * 1024, title: 200, body: 20_000 } as const

type Verdict<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string }

const ZERO = '0'.repeat(40)

/**
 * A path Dev may write. Relative, normalized, no `.git` anywhere (hooks, config), and nothing that runs
 * with the repository's secrets on GitHub (`.github/workflows`, `.github/actions`).
 */
function isPublishablePath(path: string): boolean {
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
    const [, oldMode, mode, oldSha, sha, status] = header
    const before = isRegularMode(oldMode) && isGitObjectId(oldSha)
    const after = isRegularMode(mode) && isGitObjectId(sha)
    if (status === 'A' && oldMode === '000000' && oldSha === ZERO && after) {
      files.push({ path, status, oldSha: null, mode, sha })
    } else if (status === 'M' && before && after) {
      files.push({ path, status, oldSha, mode, sha })
    } else if (status === 'D' && before && mode === '000000' && sha === ZERO) {
      files.push({ path, status, oldSha, mode: null, sha: null })
    } else {
      return { ok: false, reason: `expected a regular file change for ${path} (${oldMode} → ${mode})` }
    }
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

export function describeFiles(files: readonly Pick<ChangedFile, 'path' | 'status' | 'mode'>[]): string[] {
  return files.map((file) => `${file.status}${file.mode === '100755' ? '+x' : ''} ${file.path}`)
}
