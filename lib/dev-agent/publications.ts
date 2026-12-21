import { and, asc, eq } from 'drizzle-orm'

import { ACCOUNT_PATHS } from '../accounts/routes'
import type { Database } from '../db/database'
import { devAgentPublication, devAgentPublicationFile } from '../db/schema'
import { publicationFile } from './git-files'
import type { PublicationFile } from './git-files'

export type Publication = typeof devAgentPublication.$inferSelect

export const publicationReviewPath = (id: string): string => `${ACCOUNT_PATHS.admin}/publications/${id}`

export const createPublication = async (
  db: Database,
  input: { threadId: string; base: string; title: string; body: string; files: readonly PublicationFile[] }
): Promise<Publication> => {
  const id = crypto.randomUUID()
  const { threadId, base, title, body, files } = input
  const inserted = db.$with('inserted').as(db.insert(devAgentPublication).values({ id, threadId, base, title, body }).returning())
  const contents = db.$with('contents').as(
    db.insert(devAgentPublicationFile).values(
      files.map(({ path, status, oldSha, mode, sha, oldContent, content }, position) => ({
        publicationId: id,
        position,
        path,
        status,
        oldSha,
        mode,
        sha,
        oldContent,
        content,
      }))
    )
  )
  const [publication] = await db.with(inserted, contents).select().from(inserted)
  return publication
}

export const getPublication = async (db: Database, id: string): Promise<Publication | null> => {
  const [publication] = await db.select().from(devAgentPublication).where(eq(devAgentPublication.id, id))
  return publication ?? null
}

export const publicationFiles = async (db: Database, id: string): Promise<PublicationFile[]> => {
  const { publicationId, position, path, status, oldSha, mode, sha, oldContent, content } = devAgentPublicationFile
  const files = await db
    .select({ path, status, oldSha, mode, sha, oldContent, content })
    .from(devAgentPublicationFile)
    .where(eq(publicationId, id))
    .orderBy(asc(position))
  return files.map(publicationFile)
}

export const claimPublication = async (db: Database, id: string): Promise<boolean> => {
  const { rowCount } = await db
    .update(devAgentPublication)
    .set({ status: 'publishing' })
    .where(and(eq(devAgentPublication.id, id), eq(devAgentPublication.status, 'pending')))
  return rowCount === 1
}

export const markPublished = async (db: Database, id: string, pullUrl: string): Promise<void> => {
  await db
    .update(devAgentPublication)
    .set({ status: 'published', pullUrl })
    .where(and(eq(devAgentPublication.id, id), eq(devAgentPublication.status, 'publishing')))
}

export const invalidatePublications = async (db: Database, threadId: string): Promise<void> => {
  await db
    .update(devAgentPublication)
    .set({ status: 'invalidated' })
    .where(and(eq(devAgentPublication.threadId, threadId), eq(devAgentPublication.status, 'pending')))
}
