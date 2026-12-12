// Eve imports this module by relative path: no 'server-only', no '@/' alias.
// The review page and the GitHub publisher must use the same bytes, even if the sandbox has changed.
import { ACCOUNT_PATHS } from '../accounts/routes'
import type { Queryable } from '../db/queryable'
import { publicationFile, type LooseFile, type PublicationFile } from './git-files'

export type PublicationStatus = 'pending' | 'published' | 'invalidated'

export interface Publication {
  id: string
  threadId: string
  base: string
  title: string
  body: string
  status: PublicationStatus
  pullUrl: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function publicationReviewPath(id: string): string {
  return `${ACCOUNT_PATHS.admin}/publications/${id}`
}

const COLUMNS = `"id", "threadId", "base", "title", "body", "status", "pullUrl"`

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
  const { rows } = await db.query<LooseFile>(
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
