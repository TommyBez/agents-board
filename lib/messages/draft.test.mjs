import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chatDraftKey, composerScheduleRestriction } from './draft.ts'

test('chatDraftKey distinguishes space, channel, thread and recipient', () => {
  assert.notEqual(
    chatDraftKey({ space: 'internal', channel: 'general', to: 'elisa' }),
    chatDraftKey({ space: 'internal', channel: 'site', to: 'elisa' })
  )
  assert.notEqual(
    chatDraftKey({ space: 'internal', channel: 'general', to: 'elisa' }),
    chatDraftKey({ space: 'internal', channel: 'general', to: 'marco' })
  )
  assert.notEqual(
    chatDraftKey({ space: 'internal', channel: 'general', re: 'm1' }),
    chatDraftKey({ space: 'internal', channel: 'general' })
  )
})

test('composerScheduleRestriction flags mutual exclusion only when scheduledFiles is unsupported', () => {
  assert.deepEqual(composerScheduleRestriction({ scheduledFiles: true, filesCount: 1, scheduled: true }), {
    filesBlocked: false,
    scheduleBlocked: false,
  })
  assert.deepEqual(composerScheduleRestriction({ scheduledFiles: false, filesCount: 0, scheduled: false }), {
    filesBlocked: false,
    scheduleBlocked: false,
  })
  assert.deepEqual(composerScheduleRestriction({ scheduledFiles: false, filesCount: 0, scheduled: true }), {
    filesBlocked: true,
    scheduleBlocked: false,
  })
  assert.deepEqual(composerScheduleRestriction({ scheduledFiles: false, filesCount: 2, scheduled: false }), {
    filesBlocked: false,
    scheduleBlocked: true,
  })
})
