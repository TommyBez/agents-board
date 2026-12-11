// The review page and the GitHub publisher must use the same bytes, even if the sandbox has changed.
import type { Queryable } from '../db/queryable'

export type PublicationStatus = 'pending' | 'published' | 'invalidated'

type FileMode = '100644' | '100755'

export type ChangedFile = Readonly<{ path: string } & (
  | { status: 'A'; oldSha: null; mode: FileMode; sha: string }
  | { status: 'M'; oldSha: string; mode: FileMode; sha: string }
  | { status: 'D'; oldSha: string; mode: null; sha: null }
)>

export type PublicationFile = ChangedFile & Readonly<
  | { status: 'A'; oldContent: null; content: Uint8Array }
  | { status: 'M'; oldContent: Uint8Array; content: Uint8Array }
  | { status: 'D'; oldContent: Uint8Array; content: null }
>

export function isRegularMode(mode: string | null): mode is FileMode {
  return mode === '100644' || mode === '100755'
}

export function isGitObjectId(sha: string | null): sha is string {
  return typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha) && sha !== '0'.repeat(40)
}

// The storage columns are nullable independently. A zero-byte file and a missing blob are different.
interface FileRow {
  path: string
  status: string
  oldSha: string | null
  mode: string | null
  sha: string | null
  oldContent: Uint8Array | null
  content: Uint8Array | null
}

function isComplete(file: FileRow): file is PublicationFile {
  const before = isGitObjectId(file.oldSha) && file.oldContent instanceof Uint8Array
  const after = isRegularMode(file.mode) && isGitObjectId(file.sha) && file.content instanceof Uint8Array
  if (file.status === 'A') return file.oldSha === null && file.oldContent === null && after
  if (file.status === 'M') return before && after
  return file.status === 'D' && before && file.mode === null && file.sha === null && file.content === null
}

export function publicationFile(file: FileRow): PublicationFile {
  if (!isComplete(file)) throw new Error(`Incomplete or inconsistent publication file: ${file.path}`)
  return file
}

export interface Publication {
  id: string
  threadId: string
  base: string
  title: string
  body: string
  status: PublicationStatus
  pullUrl: string | null
  createdAt: Date
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function publicationReviewPath(id: string): string {
  return `/admin/publications/${id}`
}

const COLUMNS = `"id", "threadId", "base", "title", "body", "status", "pullUrl", "createdAt"`

export async function createPublication(
  db: Queryable,
  input: { threadId: string; base: string; title: string; body: string; files: readonly PublicationFile[] },
): Promise<Publication> {
  const { files } = input
  const { rows } = await db.query<Publication>(
    `WITH inserted AS (
       INSERT INTO "dev_agent_publication" ("id", "threadId", "base", "title", "body") VALUES ($1, $2, $3, $4, $5) RETURNING ${COLUMNS}
     ),
     files AS (
       INSERT INTO "dev_agent_publication_file" ("publicationId", "position", "path", "status", "oldSha", "mode", "sha", "oldContent", "content")
       SELECT inserted."id", f.* FROM inserted,
         unnest($6::int[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[], $12::bytea[], $13::bytea[]) AS f
     )
     SELECT * FROM inserted`,
    [
      crypto.randomUUID(),
      input.threadId,
      input.base,
      input.title,
      input.body,
      files.map((_, i) => i),
      files.map((file) => file.path),
      files.map((file) => file.status),
      files.map((file) => file.oldSha),
      files.map((file) => file.mode),
      files.map((file) => file.sha),
      files.map((file) => file.oldContent),
      files.map((file) => file.content),
    ],
  )
  return rows[0]
}

export async function getPublication(db: Queryable, id: string): Promise<Publication | null> {
  if (!UUID.test(id)) return null
  const { rows } = await db.query<Publication>(`SELECT ${COLUMNS} FROM "dev_agent_publication" WHERE "id" = $1`, [id])
  return rows[0] ?? null
}

export async function publicationFiles(db: Queryable, id: string): Promise<PublicationFile[]> {
  const { rows } = await db.query<FileRow>(
    `SELECT "path", "status", "oldSha", "mode", "sha", "oldContent", "content" FROM "dev_agent_publication_file" WHERE "publicationId" = $1 ORDER BY "position"`,
    [id],
  )
  // pg returns Buffer for bytea. The snapshot contract uses plain Uint8Array, including for empty files.
  const bytes = (value: Uint8Array | null) => value instanceof Uint8Array ? new Uint8Array(value) : value
  return rows.map((file) => publicationFile({ ...file, oldContent: bytes(file.oldContent), content: bytes(file.content) }))
}

export async function markPublished(db: Queryable, id: string, pullUrl: string): Promise<void> {
  await db.query(`UPDATE "dev_agent_publication" SET "status" = 'published', "pullUrl" = $2 WHERE "id" = $1`, [id, pullUrl])
}

export async function invalidatePublications(db: Queryable, threadId: string): Promise<void> {
  await db.query(`UPDATE "dev_agent_publication" SET "status" = 'invalidated' WHERE "threadId" = $1 AND "status" = 'pending'`, [threadId])
}
