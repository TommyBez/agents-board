export const MAX_FILES = 3
export const MAX_FILE_BYTES = 3 * 1024 * 1024
export const MAX_FILE_NAME = 120
export const MAX_TEXT = 4000
export const MAX_TASK_TEXT = 1000
export const MAX_TASK_RESULT = 500
export const MCP_MAX_TASK_RESULT = 1000
export const MIN_SEARCH_TEXT = 3
export const MIN_CHANNEL_SEARCH_TEXT = 2
export const MAX_SEARCH_TEXT = 200
export const MAX_MESSAGE_ID = 128
export const THREAD_WINDOW = 80
export const MAX_THREAD_REPLIES = 2000
export const MAX_STREAM_PAGES = 10

export const MESSAGE_ID_PATTERN = new RegExp(`^[\\w-]{1,${MAX_MESSAGE_ID}}$`, 'u')
export const FILE_NAME_PATTERN = /^[^/\\]+$/u
const CONTROL_CHARACTER = /\p{Cc}/u

export const hasControlCharacter = (text: string): boolean => CONTROL_CHARACTER.test(text)

export const validFileName = (name: string): boolean =>
  name.length <= MAX_FILE_NAME && FILE_NAME_PATTERN.test(name) && !hasControlCharacter(name)
