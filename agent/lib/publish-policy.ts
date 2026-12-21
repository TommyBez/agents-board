import { isGitObjectId, isRegularMode } from '../../lib/dev-agent/git-files'
import type { ChangedFile } from '../../lib/dev-agent/git-files'
import { FORBIDDEN_DIRECTORIES } from '../../lib/dev-agent/repository'

export const LIMITS = { files: 300, fileBytes: 2 * 1024 * 1024, totalBytes: 20 * 1024 * 1024, title: 200, body: 20_000 } as const

type Verdict<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string }

const ZERO = '0'.repeat(40)

const BELOW_SPACE = /[^ -\u{10FFFF}]/u

const isPublishablePath = (path: string): boolean => {
  if (!path || path.length > 400 || path.startsWith('/') || path.endsWith('/')) {
    return false
  }
  if (BELOW_SPACE.test(path) || path.includes('\u007F') || path.includes('\\')) {
    return false
  }
  const segments = path.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..' || segment.toLowerCase() === '.git')) {
    return false
  }
  const lower = path.toLowerCase()
  return !FORBIDDEN_DIRECTORIES.some((directory) => lower.startsWith(directory))
}

const RAW_CHANGE = /^:(?<oldMode>\d{6}) (?<mode>\d{6}) (?<oldSha>[0-9a-f]{40}) (?<sha>[0-9a-f]{40}) (?<status>[AMD])$/u

const regularFileChange = (path: string, { oldMode, mode, oldSha, sha, status }: Record<string, string>): ChangedFile | null => {
  const before = isRegularMode(oldMode) && isGitObjectId(oldSha)
  const after = isRegularMode(mode) && isGitObjectId(sha)
  if (status === 'A' && oldMode === '000000' && oldSha === ZERO && after) {
    return { path, status, oldSha: null, mode, sha }
  }
  if (status === 'M' && before && after) {
    return { path, status, oldSha, mode, sha }
  }
  if (status === 'D' && before && mode === '000000' && sha === ZERO) {
    return { path, status, oldSha, mode: null, sha: null }
  }
  return null
}

const byPath = (a: ChangedFile, b: ChangedFile): number => {
  if (a.path < b.path) {
    return -1
  }
  return a.path > b.path ? 1 : 0
}

export const parseRawDiff = (raw: string): Verdict<ChangedFile[]> => {
  const parts = raw.split('\0')
  if (parts.at(-1) === '') {
    parts.pop()
  }
  if (parts.length % 2 !== 0) {
    return { ok: false, reason: 'unexpected diff output' }
  }
  const files: ChangedFile[] = []
  for (let i = 0; i < parts.length; i += 2) {
    const change = RAW_CHANGE.exec(parts[i])?.groups
    const path = parts[i + 1]
    if (!change) {
      return { ok: false, reason: `unsupported change ${JSON.stringify(parts[i].slice(0, 80))}` }
    }
    if (!isPublishablePath(path)) {
      return { ok: false, reason: `path not allowed: ${JSON.stringify(path.slice(0, 200))}` }
    }
    const file = regularFileChange(path, change)
    if (!file) {
      return { ok: false, reason: `expected a regular file change for ${path} (${change.oldMode} → ${change.mode})` }
    }
    files.push(file)
  }
  if (files.length === 0) {
    return { ok: false, reason: 'no changes to publish' }
  }
  if (files.length > LIMITS.files) {
    return { ok: false, reason: `too many files (${files.length} > ${LIMITS.files})` }
  }
  if (new Set(files.map((file) => file.path)).size !== files.length) {
    return { ok: false, reason: 'duplicate paths' }
  }
  return { ok: true, value: files.toSorted(byPath) }
}

export const blobSha = async (content: Uint8Array): Promise<string> => {
  const header = new TextEncoder().encode(`blob ${content.byteLength}\0`)
  const data = new Uint8Array(header.byteLength + content.byteLength)
  data.set(header)
  data.set(content, header.byteLength)
  const digest = await crypto.subtle.digest('SHA-1', data)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export const describeFiles = (files: readonly Pick<ChangedFile, 'path' | 'status' | 'mode'>[]): string[] =>
  files.map((file) => `${file.status}${file.mode === '100755' ? '+x' : ''} ${file.path}`)
