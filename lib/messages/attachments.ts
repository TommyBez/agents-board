import { MAX_FILE_BYTES, MAX_FILE_NAME, MAX_FILES, validFileName } from '@/lib/board/limits'

export const MAX_FILES_SIZE = `${MAX_FILE_BYTES / 1024 / 1024} MB`

export const fileProblem = (files: File[]): string | null => {
  if (files.length > MAX_FILES) {
    return `Attach up to ${MAX_FILES} files.`
  }
  if (files.some((file) => !validFileName(file.name))) {
    return `Choose a valid file name, up to ${MAX_FILE_NAME} characters.`
  }
  if (files.some((file) => !file.size)) {
    return 'A file is empty.'
  }
  if (files.reduce((bytes, file) => bytes + file.size, 0) > MAX_FILE_BYTES) {
    return `Attachments can be up to ${MAX_FILES_SIZE} in total.`
  }
  return null
}
