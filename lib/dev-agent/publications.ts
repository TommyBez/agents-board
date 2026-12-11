// Publication snapshots (dev_agent_publication* in lib/db/schema.ts): the change Dev asks the administrator to
// publish, copied out of the sandbox by prepare_pull_request. The administrator reads it at
// /admin/publications/<id> and approves it in the thread; publish_pull_request publishes these stored
// bytes, never the sandbox again. Cancelling or reassigning the task invalidates its pending ones.
//
// Only type imports, plain SQL over any `pg`-compatible client: the app and the agent share it.
import type { Queryable } from './records'

export type PublicationStatus = 'pending' | 'published' | 'invalidated'

export interface PublicationFile {
  path: string
  status: 'A' | 'M' | 'D'
  oldSha: string | null
  mode: '100644' | '100755' | null
  sha: string | null
  oldContent: Uint8Array | null
  content: Uint8Array | null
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

/** The app page where the administrator reads a snapshot before approving it (app/admin/publications/[id]). */
export function publicationReviewPath(id: string): string {
  return `/admin/publications/${id}`
}

const COLUMNS = `"id", "threadId", "base", "title", "body", "status", "pullUrl", "createdAt"`

function toPublication(row: Record<string, unknown>): Publication {
  return {
    id: String(row.id),
    threadId: String(row.threadId),
    base: String(row.base),
    title: String(row.title),
    body: String(row.body),
    status: row.status as PublicationStatus,
    pullUrl: (row.pullUrl as string | null) ?? null,
    createdAt: new Date(row.createdAt as string),
  }
}

/** Stores a snapshot and all its files in one statement. */
export async function createPublication(
  db: Queryable,
  input: { threadId: string; base: string; title: string; body: string; files: readonly PublicationFile[] },
): Promise<Publication> {
  const { files } = input
  const { rows } = await db.query(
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
  return toPublication(rows[0])
}

export async function getPublication(db: Queryable, id: string): Promise<Publication | null> {
  if (!UUID.test(id)) return null
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM "dev_agent_publication" WHERE "id" = $1`, [id])
  return rows[0] ? toPublication(rows[0]) : null
}

export async function publicationFiles(db: Queryable, id: string): Promise<PublicationFile[]> {
  const { rows } = await db.query(
    `SELECT "path", "status", "oldSha", "mode", "sha", "oldContent", "content" FROM "dev_agent_publication_file" WHERE "publicationId" = $1 ORDER BY "position"`,
    [id],
  )
  const bytes = (value: unknown) => (value ? new Uint8Array(value as Uint8Array) : null)
  return rows.map((row) => ({
    path: String(row.path),
    status: row.status as PublicationFile['status'],
    oldSha: (row.oldSha as string | null) ?? null,
    mode: (row.mode as PublicationFile['mode']) ?? null,
    sha: (row.sha as string | null) ?? null,
    oldContent: bytes(row.oldContent),
    content: bytes(row.content),
  }))
}

export async function markPublished(db: Queryable, id: string, pullUrl: string): Promise<void> {
  await db.query(`UPDATE "dev_agent_publication" SET "status" = 'published', "pullUrl" = $2 WHERE "id" = $1`, [id, pullUrl])
}

/** The task left Dev (cancelled, reassigned, completed by hand): nothing prepared in its thread is published. */
export async function invalidatePublications(db: Queryable, threadId: string): Promise<void> {
  await db.query(`UPDATE "dev_agent_publication" SET "status" = 'invalidated' WHERE "threadId" = $1 AND "status" = 'pending'`, [threadId])
}
