import { test } from 'node:test'
import assert from 'node:assert/strict'
import { publicationFiles } from '../../lib/dev-agent/publications.ts'
import { blobSha, describeFiles, parseRawDiff } from './publish-policy.ts'

const sha = (c) => c.repeat(40)
const zero = '0'.repeat(40)
const entry = (oldMode, newMode, oldSha, newSha, status, path) => `:${oldMode} ${newMode} ${oldSha} ${newSha} ${status}\0${path}\0`

test('a single unsafe path rejects the entire publication', () => {
  const add = (path) => entry('000000', '100644', zero, sha('a'), 'A', path)
  const safe = add('.github/CODEOWNERS') + add('app/my page.tsx')
  assert.equal(parseRawDiff(safe).ok, true)
  for (const path of [
    '/etc/passwd', '../x', 'a/../b', 'a//b', 'a/./b', 'dir/', 'a\\b', 'a\nb', '',
    '.git/config', 'sub/.GIT/hooks/pre-commit', '.GitHub/Workflows/x.yml', '.github/actions/a/action.yml',
  ]) {
    assert.equal(parseRawDiff(safe + add(path)).ok, false, JSON.stringify(path))
  }
})

test('parses added, modified, executable and deleted files, sorted', () => {
  const raw =
    entry('100644', '100644', sha('a'), sha('b'), 'M', 'lib/z.ts') +
    entry('000000', '100755', zero, sha('c'), 'A', 'scripts/run.sh') +
    entry('100644', '000000', sha('d'), zero, 'D', 'old.txt')
  const parsed = parseRawDiff(raw)
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.value, [
    { path: 'lib/z.ts', status: 'M', oldSha: sha('a'), mode: '100644', sha: sha('b') },
    { path: 'old.txt', status: 'D', oldSha: sha('d'), mode: null, sha: null },
    { path: 'scripts/run.sh', status: 'A', oldSha: null, mode: '100755', sha: sha('c') },
  ])
  assert.deepEqual(describeFiles(parsed.value), ['M lib/z.ts', 'D old.txt', 'A+x scripts/run.sh'])
})

test('a permission change keeps the blob and uses the new executable bit', () => {
  const parsed = parseRawDiff(entry('100644', '100755', sha('a'), sha('a'), 'M', 'run'))
  assert.deepEqual(parsed, { ok: true, value: [{ path: 'run', status: 'M', oldSha: sha('a'), mode: '100755', sha: sha('a') }] })
})

test('refuses symlinks and submodules on either side of the change, including deletions', () => {
  for (const mode of ['120000', '160000']) {
    assert.equal(parseRawDiff(entry('000000', mode, zero, sha('a'), 'A', 'link')).ok, false)
    assert.equal(parseRawDiff(entry(mode, '000000', sha('a'), zero, 'D', 'link')).ok, false)
    assert.equal(parseRawDiff(entry(mode, '100644', sha('a'), sha('b'), 'M', 'link')).ok, false)
  }
  assert.equal(parseRawDiff(entry('100644', '120000', sha('a'), sha('b'), 'T', 'x')).ok, false)
})

test('refuses empty, malformed and ambiguous diffs', () => {
  assert.equal(parseRawDiff('garbage\0x\0').ok, false)
  assert.equal(parseRawDiff(':100644 100644 abc def M\0x\0').ok, false)
  assert.equal(parseRawDiff(entry('100644', '000000', sha('a'), sha('b'), 'D', 'x')).ok, false)
  assert.equal(parseRawDiff(entry('100644', '000000', zero, zero, 'D', 'x')).ok, false)
  assert.equal(parseRawDiff(entry('100644', '100644', zero, sha('b'), 'M', 'x')).ok, false)
  assert.equal(parseRawDiff(entry('000000', '100644', sha('a'), sha('b'), 'A', 'x')).ok, false)
  assert.equal(parseRawDiff(entry('100644', '100644', zero, sha('b'), 'A', 'x')).ok, false)
  assert.equal(parseRawDiff(entry('000000', '100644', zero, zero, 'A', 'x')).ok, false)
  assert.equal(parseRawDiff('').ok, false)
  assert.equal(parseRawDiff(entry('000000', '100644', zero, sha('a'), 'A', 'x') + entry('000000', '100644', zero, sha('b'), 'A', 'x')).ok, false)
})

test('an empty stored file is publishable, but missing data cannot turn an update into a deletion', async () => {
  const empty = new Uint8Array()
  const update = { path: 'readme', status: 'M', oldSha: sha('a'), oldContent: new Uint8Array([97]), mode: '100644', sha: sha('b'), content: empty }
  const addition = { ...update, path: 'empty', status: 'A', oldSha: null, oldContent: null }
  const deletion = { ...update, path: 'obsolete', status: 'D', mode: null, sha: null, content: null }
  const rows = [addition, update, deletion]
  const read = (files) => publicationFiles({ query: async () => ({ rows: files }) }, 'draft')
  assert.deepEqual(await read(rows), rows)
  for (const field of ['sha', 'content', 'mode', 'oldContent', 'oldSha']) {
    await assert.rejects(read([addition, { ...update, [field]: null }]), field)
  }
  await assert.rejects(read([{ ...addition, oldSha: sha('c') }]))
  await assert.rejects(read([{ ...deletion, content: empty }]))
  await assert.rejects(read([{ ...update, mode: '120000' }]))
})

test('blob IDs match git', async () => {
  assert.equal(await blobSha(new TextEncoder().encode('hello\n')), 'ce013625030ba8dba906f756967f9e9ca394464a')
  assert.equal(await blobSha(new Uint8Array()), 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')
})
