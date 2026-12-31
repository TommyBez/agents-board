import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mentionsDev } from './identity.ts'

test('only a complete Dev mention in prose can open a thread', () => {
  for (const text of ['@dev look here', 'hi @Dev, can you?', 'ok @[vercel:project:one+dev] thanks', '@dev.']) {
    assert.equal(mentionsDev(text), true, text)
  }
  for (const text of [
    '@developer',
    '@dev.ops',
    '@dev-ops',
    'foo@dev',
    '@x/dev',
    '@dev/tools',
    '`@dev`',
    '```\n@dev\n```',
    'dev',
    '@[p:x+devops]',
  ]) {
    assert.equal(mentionsDev(text), false, text)
  }
})
