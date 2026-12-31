import assert from 'node:assert/strict'
import { test } from 'node:test'

import { changedRow, inboxPreview } from './model.ts'

const row = { unread: true, snoozed: null, gone: false }

const message = (id, handle, name, text, deleted = false) => ({
  id,
  channel: 'general',
  text,
  re: null,
  createdAt: '2026-12-19T08:00:00.000Z',
  editedAt: null,
  author: { handle, name, kind: 'human', listed: true },
  reactions: [],
  revision: 0,
  deleted,
  attachments: [],
  viewerMayEdit: false,
  task: null,
})

test('an inbox change flips read state and leaves the folder the row no longer belongs to', () => {
  assert.deepEqual(changedRow(row, { action: 'read', id: 'm-1' }, 'unread'), { ...row, unread: false })
  assert.deepEqual(changedRow({ ...row, unread: false }, { action: 'unread', id: 'm-1' }, 'all'), row)
  assert.deepEqual(changedRow(row, { action: 'remove', id: 'm-1' }, 'all'), { ...row, gone: true })
  const until = '2026-12-19T08:00:00.000Z'
  assert.deepEqual(changedRow(row, { action: 'snooze', id: 'm-1', until }, 'all'), { ...row, snoozed: until, gone: true })
  assert.deepEqual(changedRow(row, { action: 'snooze', id: 'm-1', until }, 'snoozed'), { ...row, snoozed: until })
  assert.deepEqual(changedRow({ ...row, snoozed: until }, { action: 'unsnooze', id: 'm-1' }, 'snoozed'), { ...row, gone: true })
  assert.deepEqual(changedRow({ ...row, snoozed: until }, { action: 'unsnooze', id: 'm-1' }, 'all'), row)
})

test('inbox preview aligns avatar author with the primary message shown', () => {
  const opener = message('m-1', 'giulia', 'Giulia Rossi', 'Publish the price list\n\nExpected result · Link ready')
  const reply = message('m-2', 'elisa', 'Elisa Bianchi', 'I updated the prices')
  const deletedReply = message('m-3', 'elisa', 'Elisa Bianchi', '', true)
  const deletedOpener = message('m-4', 'giulia', 'Giulia Rossi', '', true)

  assert.deepEqual(inboxPreview({ first: opener, last: opener }), {
    author: opener.author,
    text: 'Publish the price list',
    context: null,
  })
  assert.deepEqual(inboxPreview({ first: opener, last: reply }), {
    author: reply.author,
    text: 'I updated the prices',
    context: 'Publish the price list',
  })
  assert.deepEqual(inboxPreview({ first: opener, last: deletedReply }), {
    author: opener.author,
    text: 'Publish the price list',
    context: null,
  })
  assert.deepEqual(inboxPreview({ first: deletedOpener, last: reply }), {
    author: reply.author,
    text: 'I updated the prices',
    context: null,
  })
})
