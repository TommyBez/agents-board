import assert from 'node:assert/strict'
import { test } from 'node:test'

import { testDatabase } from '../testing/database.mjs'
import { createPublication, getPublication, invalidatePublications, markPublished, publicationFiles } from './publications.ts'

const { db } = await testDatabase()

const bytes = (text) => new TextEncoder().encode(text)

test('publications keep every file with its old and new bytes, and only pending ones are invalidated', async () => {
  const files = [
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
  const draft = { threadId: 'p1', base: 'a'.repeat(40), title: 'T', body: 'B', files }
  const first = await createPublication(db, draft)
  assert.equal(first.status, 'pending')
  assert.deepEqual(await publicationFiles(db, first.id), files)
  await markPublished(db, first.id, 'https://github.com/x/pull/1')
  const second = await createPublication(db, draft)
  await invalidatePublications(db, 'p1')
  const published = await getPublication(db, first.id)
  assert.equal(published.status, 'published')
  assert.equal(published.pullUrl, 'https://github.com/x/pull/1')
  const invalidated = await getPublication(db, second.id)
  assert.equal(invalidated.status, 'invalidated')
  assert.equal(await getPublication(db, 'not-a-uuid'), null)
})
