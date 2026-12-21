import { ACCOUNT_PATHS } from '../accounts/routes'
import type { Queryable } from '../db/queryable'
import { publicationFile } from './git-files'
import type { LooseFile, PublicationFile } from './git-files'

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

export const publicationReviewPath = (id: string): string => `${ACCOUNT_PATHS.admin}/publications/${id}`

const COLUMNS = `"id", "threadId", "base", "title", "body", "status", "pullUrl"`

export const createPublication = async (
  db: Queryable,
  input: { threadId: string; base: string; title: string; body: string; files: readonly PublicationFile[] }
): Promise<Publication> => {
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
    ]
  )
  return rows[0]
}

export const getPublication = async (db: Queryable, id: string): Promise<Publication | null> => {
  const { rows } = await db.query<Publication>(`SELECT ${COLUMNS} FROM "dev_agent_publication" WHERE "id" = $1`, [id])
  return rows[0] ?? null
}

const bytes = (value: Uint8Array | null) => (value instanceof Uint8Array ? new Uint8Array(value) : value)

export const publicationFiles = async (db: Queryable, id: string): Promise<PublicationFile[]> => {
  const { rows } = await db.query<LooseFile>(
    `SELECT "path", "status", "oldSha", "mode", "sha", "oldContent", "content" FROM "dev_agent_publication_file" WHERE "publicationId" = $1 ORDER BY "position"`,
    [id]
  )
  return rows.map((file) => publicationFile({ ...file, oldContent: bytes(file.oldContent), content: bytes(file.content) }))
}

export const markPublished = async (db: Queryable, id: string, pullUrl: string): Promise<void> => {
  await db.query(`UPDATE "dev_agent_publication" SET "status" = 'published', "pullUrl" = $2 WHERE "id" = $1`, [id, pullUrl])
}

export const invalidatePublications = async (db: Queryable, threadId: string): Promise<void> => {
  await db.query(`UPDATE "dev_agent_publication" SET "status" = 'invalidated' WHERE "threadId" = $1 AND "status" = 'pending'`, [threadId])
}
