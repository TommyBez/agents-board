import assert from 'node:assert/strict'
import { test } from 'node:test'

import { publicationReviewPath } from '../../lib/dev-agent/publications.ts'
import { PUBLICATION_FILES, seedPublication } from '../../lib/testing/publication.mjs'
import { checkLayout, db, workspace } from './helpers.mjs'

const line = async (article, text) => {
  await article.getByText(text).waitFor()
}

test('the admin reviews the diffs of a publication and other members cannot open it', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const publication = await seedPublication(db)
  const path = publicationReviewPath(publication.id)

  const admin = await app.signIn('giulia')
  await admin.goto(path)
  await admin.getByRole('heading', { name: publication.title, level: 1 }).waitFor()
  await admin.getByText('In attesa di approvazione', { exact: true }).waitFor()
  const diff = (status, file) => admin.getByRole('article').filter({ hasText: `${status} ${file}` })
  await line(diff('A', PUBLICATION_FILES.added), /^\+export const relativeDay/u)
  await line(diff('M', PUBLICATION_FILES.modified), /^-.*Nessun elemento/u)
  await line(diff('M', PUBLICATION_FILES.modified), /^\+.*Ancora niente da mostrare/u)
  await line(diff('D', PUBLICATION_FILES.deleted), /^-export const legacyDate/u)
  assert.equal(await admin.getByRole('article').count(), 3)
  await checkLayout(admin, 'publication')

  const member = await app.signIn('elisa')
  await member.goto(path)
  await member.getByRole('heading', { name: 'Pagina non disponibile' }).waitFor()
  assert.equal(await member.getByText(publication.title).count(), 0)
  assert.equal(await member.getByRole('article').count(), 0)
  assert.deepEqual(app.errors, [])
})
