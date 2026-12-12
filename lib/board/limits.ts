export const MAX_FILES = 3
export const MAX_FILE_BYTES = 3 * 1024 * 1024

export function fileProblem(files: File[]): string | null {
  if (files.length > MAX_FILES) return 'Allega fino a 3 file.'
  if (files.some((file) => !file.name || file.name.length > 120 || /[/\\\u0000-\u001f]/.test(file.name))) return 'Scegli un nome di file valido, fino a 120 caratteri.'
  if (files.some((file) => !file.size)) return 'Un file è vuoto.'
  if (files.reduce((bytes, file) => bytes + file.size, 0) > MAX_FILE_BYTES) return 'Gli allegati possono pesare fino a 3 MB in totale.'
  return null
}

export const MAX_TEXT = 4_000
export const MAX_TASK_TEXT = 1_000
export const MAX_TASK_RESULT = 500
