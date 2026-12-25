import { MAX_FILE_BYTES, MAX_FILE_NAME, MAX_FILES, validFileName } from '@/lib/board/limits'

export const MAX_FILES_SIZE = `${MAX_FILE_BYTES / 1024 / 1024} MB`

export const FILES_HINT = `Fino a ${MAX_FILES} file · ${MAX_FILES_SIZE} totali`

export const fileProblem = (files: File[]): string | null => {
  const bytes = files.reduce((total, file) => total + file.size, 0)
  const problems: [boolean, string][] = [
    [files.length > MAX_FILES, `Allega fino a ${MAX_FILES} file.`],
    [files.some((file) => !validFileName(file.name)), `Scegli un nome di file valido, fino a ${MAX_FILE_NAME} caratteri.`],
    [files.some((file) => !file.size), 'Un file è vuoto.'],
    [bytes > MAX_FILE_BYTES, `Gli allegati possono pesare fino a ${MAX_FILES_SIZE} in totale.`],
  ]
  return problems.find(([found]) => found)?.[1] ?? null
}
