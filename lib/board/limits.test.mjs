import assert from 'node:assert/strict'
import test from 'node:test'

import { MAX_FILE_NAME, validFileName } from './limits.ts'

test('a file name has no slashes or control characters and stays within the limit', () => {
  for (const name of ['report.md', 'Relazione finale – é.pdf', '図.png', 'x'.repeat(MAX_FILE_NAME)]) {
    assert.equal(validFileName(name), true, name)
  }
  for (const name of ['', '../report.md', String.raw`c:\report.md`, 'a\u0000b', 'a\nb', 'a\u007Fb', 'x'.repeat(MAX_FILE_NAME + 1)]) {
    assert.equal(validFileName(name), false, JSON.stringify(name))
  }
})
