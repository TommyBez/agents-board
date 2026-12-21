import { MAX_FILE_BYTES, MAX_FILE_NAME, MAX_FILES, validFileName } from '@/lib/board/limits'

export const MAX_FILES_SIZE = `${MAX_FILE_BYTES / 1024 / 1024} MB`

export const FILES_HINT = `Fino a ${MAX_FILES} file · ${MAX_FILES_SIZE} totali`

export const fileProblem = (files: File[]): string | null => {
  if (files.length > MAX_FILES) {
    return `Allega fino a ${MAX_FILES} file.`
  }
  if (files.some((file) => !validFileName(file.name))) {
    return `Scegli un nome di file valido, fino a ${MAX_FILE_NAME} caratteri.`
  }
  if (files.some((file) => !file.size)) {
    return 'Un file è vuoto.'
  }
  if (files.reduce((bytes, file) => bytes + file.size, 0) > MAX_FILE_BYTES) {
    return `Gli allegati possono pesare fino a ${MAX_FILES_SIZE} in totale.`
  }
  return null
}
