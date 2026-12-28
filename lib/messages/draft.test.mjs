import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chatDraftKey, composerScheduleRestriction, EMPTY_CHAT_DRAFT, isEmptyChatDraft, switchChatDraftDestination } from './draft.ts'

const memoryStore = () => {
  const map = new Map()
  return {
    read: (key) => map.get(key),
    save: (key, value) => {
      if (isEmptyChatDraft(value)) {
        map.delete(key)
      } else {
        map.set(key, value)
      }
    },
    remove: (key) => {
      map.delete(key)
    },
  }
}

test('chatDraftKey distinguishes space, channel, thread and recipient', () => {
  assert.notEqual(
    chatDraftKey({ space: 'interno', channel: 'generale', to: 'elisa' }),
    chatDraftKey({ space: 'interno', channel: 'cantiere', to: 'elisa' })
  )
  assert.notEqual(
    chatDraftKey({ space: 'interno', channel: 'generale', to: 'elisa' }),
    chatDraftKey({ space: 'interno', channel: 'generale', to: 'marco' })
  )
  assert.notEqual(
    chatDraftKey({ space: 'interno', channel: 'generale', re: 'm1' }),
    chatDraftKey({ space: 'interno', channel: 'generale' })
  )
})

test('switchChatDraftDestination restores an existing destination draft when current is empty', () => {
  const store = memoryStore()
  const targetKey = chatDraftKey({ space: 'interno', channel: 'generale', to: 'elisa' })
  const saved = { ...EMPTY_CHAT_DRAFT, text: 'Bozza salvata in generale' }
  store.save(targetKey, saved)

  const switched = switchChatDraftDestination(store, { space: 'interno', channel: 'riservato', to: 'elisa' }, 'generale', EMPTY_CHAT_DRAFT)
  assert.equal(switched.channel, 'generale')
  assert.equal(switched.key, targetKey)
  assert.deepEqual(switched.draft, saved)
})

test('switchChatDraftDestination moves a non-empty draft to the new channel key and clears clientId', () => {
  const store = memoryStore()
  const from = { space: 'interno', channel: 'riservato', to: 'elisa' }
  const oldKey = chatDraftKey(from)
  const newKey = chatDraftKey({ ...from, channel: 'generale' })
  const active = { ...EMPTY_CHAT_DRAFT, text: 'Ciao Elisa', clientId: 'cid-1' }
  store.save(oldKey, active)

  const switched = switchChatDraftDestination(store, from, 'generale', active)
  assert.equal(switched.channel, 'generale')
  assert.equal(switched.key, newKey)
  assert.equal(switched.draft.text, 'Ciao Elisa')
  assert.equal(switched.draft.clientId, undefined)
  assert.equal(store.read(oldKey), undefined)
  assert.deepEqual(store.read(newKey), { ...EMPTY_CHAT_DRAFT, text: 'Ciao Elisa', clientId: undefined })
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
