// Eve imports this module by relative path: no 'server-only', no '@/' alias.
export const MAX_FILES = 3
export const MAX_FILE_BYTES = 3 * 1024 * 1024
export const MAX_FILE_NAME = 120
export const MAX_TEXT = 4_000
export const MAX_TASK_TEXT = 1_000
export const MAX_TASK_RESULT = 500
export const MIN_SEARCH_TEXT = 3
/** Board scans a single channel for shorter text. */
export const MIN_CHANNEL_SEARCH_TEXT = 2
export const MAX_SEARCH_TEXT = 200

export const FILE_NAME_PATTERN = /^[^/\\\u0000-\u001f]+$/

export function validFileName(name: string): boolean {
  return name.length <= MAX_FILE_NAME && FILE_NAME_PATTERN.test(name)
}
