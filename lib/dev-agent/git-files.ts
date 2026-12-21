type FileMode = '100644' | '100755'

export type ChangedFile = Readonly<
  { path: string } & (
    | { status: 'A'; oldSha: null; mode: FileMode; sha: string }
    | { status: 'M'; oldSha: string; mode: FileMode; sha: string }
    | { status: 'D'; oldSha: string; mode: null; sha: null }
  )
>

export type PublicationFile = ChangedFile &
  Readonly<
    | { status: 'A'; oldContent: null; content: Uint8Array }
    | { status: 'M'; oldContent: Uint8Array; content: Uint8Array }
    | { status: 'D'; oldContent: Uint8Array; content: null }
  >

export const isRegularMode = (mode: string | null): mode is FileMode => mode === '100644' || mode === '100755'

export const isGitObjectId = (sha: string | null): sha is string =>
  typeof sha === 'string' && /^[0-9a-f]{40}$/u.test(sha) && sha !== '0'.repeat(40)

export interface LooseFile {
  path: string
  status: string
  oldSha: string | null
  mode: string | null
  sha: string | null
  oldContent: Uint8Array | null
  content: Uint8Array | null
}

const isComplete = (file: LooseFile): file is PublicationFile => {
  const before = isGitObjectId(file.oldSha) && file.oldContent instanceof Uint8Array
  const after = isRegularMode(file.mode) && isGitObjectId(file.sha) && file.content instanceof Uint8Array
  if (file.status === 'A') {
    return file.oldSha === null && file.oldContent === null && after
  }
  if (file.status === 'M') {
    return before && after
  }
  return file.status === 'D' && before && file.mode === null && file.sha === null && file.content === null
}

export const publicationFile = (file: LooseFile): PublicationFile => {
  if (!isComplete(file)) {
    throw new Error(`Incomplete or inconsistent publication file: ${file.path}`)
  }
  return file
}
