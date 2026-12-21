import assert from 'node:assert/strict'
import { test } from 'node:test'

import { changedRow } from './model.ts'

const row = { unread: true, snoozed: null, gone: false }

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
