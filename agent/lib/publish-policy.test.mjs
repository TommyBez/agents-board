// Run with: node --test agent/lib/publish-policy.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blobSha, describeFiles, isPublishablePath, parseRawDiff } from './publish-policy.ts'

const sha = (c) => c.repeat(40)
const zero = '0'.repeat(40)
const entry = (oldMode, newMode, oldSha, newSha, status, path) => `:${oldMode} ${newMode} ${oldSha} ${newSha} ${status}\0${path}\0`

test('paths: relative, no .git, no workflows', () => {
  for (const path of ['app/page.tsx', '.github/CODEOWNERS', 'README.md', 'lib/a.test.mjs']) assert.equal(isPublishablePath(path), true, path)
  for (const path of ['/etc/passwd', '../x', 'a/../b', '.git/config', 'sub/.GIT/hooks/pre-commit', '.github/workflows/ci.yml', '.GitHub/Workflows/x.yml', '.github/actions/a/action.yml', 'a//b', 'a/./b', 'dir/', 'a\\b', 'a\nb', ''])
    assert.equal(isPublishablePath(path), false, JSON.stringify(path))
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

test('refuses symlinks, submodules, type changes, bad paths, junk and nothing', () => {
  assert.equal(parseRawDiff(entry('000000', '120000', zero, sha('a'), 'A', 'link')).ok, false)
  assert.equal(parseRawDiff(entry('000000', '160000', zero, sha('a'), 'A', 'sub')).ok, false)
  assert.equal(parseRawDiff(entry('100644', '120000', sha('a'), sha('b'), 'T', 'x')).ok, false)
  assert.equal(parseRawDiff(entry('000000', '100644', zero, sha('a'), 'A', '.github/workflows/x.yml')).ok, false)
  assert.equal(parseRawDiff(entry('000000', '100644', zero, sha('a'), 'A', '.git/hooks/post-checkout')).ok, false)
  assert.equal(parseRawDiff('garbage\0x\0').ok, false)
  assert.equal(parseRawDiff(':100644 100644 abc def M\0x\0').ok, false)
  assert.equal(parseRawDiff('').ok, false)
  assert.equal(parseRawDiff(entry('000000', '100644', zero, sha('a'), 'A', 'x') + entry('000000', '100644', zero, sha('b'), 'A', 'x')).ok, false)
})

test('blob IDs match git', async () => {
  // `printf 'hello\n' | git hash-object --stdin`
  assert.equal(await blobSha(new TextEncoder().encode('hello\n')), 'ce013625030ba8dba906f756967f9e9ca394464a')
  assert.equal(await blobSha(new Uint8Array()), 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')
})
