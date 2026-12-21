import assert from 'node:assert/strict'
import { test } from 'node:test'

import { attachmentsField } from './attachments.ts'

test('an attachment carries its bytes, never a Board attachment id that could copy a file from an unreadable channel', () => {
  assert.equal(attachmentsField.safeParse([{ name: 'leak.pdf', id: 'att_from_private_channel' }]).success, false)
  assert.equal(attachmentsField.safeParse([{ name: 'ok.md', text: 'hello' }]).success, true)
})
