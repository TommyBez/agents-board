import assert from 'node:assert/strict'
import { test } from 'node:test'

import { testDatabase } from '../testing/database.mjs'
import {
  claimPublication,
  createPublication,
  getPublication,
  invalidatePublications,
  markPublished,
  publicationFiles,
} from './publications.ts'

const { db } = await testDatabase()

const bytes = (text) => new TextEncoder().encode(text)

const FILES = [
  {
    path: 'z.bin',
    status: 'M',
    oldSha: 'b'.repeat(40),
    mode: '100644',
    sha: 'c'.repeat(40),
    oldContent: bytes('old\n'),
    content: new Uint8Array([0, 255, 92]),
  },
  { path: 'empty.sh', status: 'A', oldSha: null, mode: '100755', sha: 'e'.repeat(40), oldContent: null, content: new Uint8Array() },
  { path: 'gone.txt', status: 'D', oldSha: 'd'.repeat(40), mode: null, sha: null, oldContent: bytes('x'), content: null },
]
const DRAFT = { threadId: 'p1', base: 'a'.repeat(40), title: 'T', body: 'B', files: FILES }

test('publications keep every file with its old and new bytes, and only pending ones are invalidated', async () => {
  const first = await createPublication(db, DRAFT)
  assert.equal(first.status, 'pending')
  assert.deepEqual(await publicationFiles(db, first.id), FILES)
  assert.equal(await claimPublication(db, first.id), true)
  await markPublished(db, first.id, 'https://github.com/x/pull/1')
  const second = await createPublication(db, DRAFT)
  await invalidatePublications(db, 'p1')
  const published = await getPublication(db, first.id)
  assert.equal(published.status, 'published')
  assert.equal(published.pullUrl, 'https://github.com/x/pull/1')
  const invalidated = await getPublication(db, second.id)
  assert.equal(invalidated.status, 'invalidated')
  assert.equal(await getPublication(db, 'not-a-uuid'), null)
})

const PULL_URL = 'https://github.com/x/pull/2'
const prepared = async (threadId) => await createPublication(db, { ...DRAFT, threadId })
const statusOf = async (id) => {
  const { status, pullUrl } = await getPublication(db, id)
  return { status, pullUrl }
}

test('one of many concurrent claims wins, and only a claimed publication becomes published', async () => {
  const { id } = await prepared('p2')
  await markPublished(db, id, PULL_URL)
  assert.deepEqual(await statusOf(id), { status: 'pending', pullUrl: null })
  const claims = await Promise.all(Array.from({ length: 8 }, async () => await claimPublication(db, id)))
  assert.equal(claims.filter(Boolean).length, 1)
  await markPublished(db, id, PULL_URL)
  assert.deepEqual(await statusOf(id), { status: 'published', pullUrl: PULL_URL })
})

test('a withdrawal stops a publication before the claim and leaves a claimed one to finish', async () => {
  const withdrawn = await prepared('p3')
  await invalidatePublications(db, 'p3')
  assert.equal(await claimPublication(db, withdrawn.id), false)
  await markPublished(db, withdrawn.id, PULL_URL)
  assert.deepEqual(await statusOf(withdrawn.id), { status: 'invalidated', pullUrl: null })

  const started = await prepared('p4')
  await claimPublication(db, started.id)
  await invalidatePublications(db, 'p4')
  assert.deepEqual(await statusOf(started.id), { status: 'publishing', pullUrl: null })
})
