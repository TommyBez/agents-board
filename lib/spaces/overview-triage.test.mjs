import assert from 'node:assert/strict'
import { test } from 'node:test'

import { defaultTriageTab, triageOverview } from './overview-triage.ts'

const space = (path, name) => ({ id: `id-${path}`, name, path, side: 'team' })
const internal = space('internal', 'Internal')
const aurora = space('s-aurora', 'Aurora')

const taskRow = (id, target) => ({
  space: target,
  task: { id, channel: 'general', state: 'blocked' },
  title: `Task ${id}`,
  version: 1,
  href: `/spaces/${target.path}/open/${id}`,
})

const messageRow = (id, thread, target, version = 1) => ({
  id,
  version,
  thread,
  space: target,
  channel: 'general',
  author: { handle: 'elisa', name: 'Elisa', kind: 'human', listed: true },
  text: `Message ${id}`,
  context: null,
  reasons: ['mention'],
  unreadTask: null,
  at: '2026-12-29T10:00:00.000Z',
  href: `/spaces/${target.path}/inbox/conversation/${id}`,
})

test('triageOverview merges unread notifications already shown in waiting or assigned tasks', () => {
  const data = {
    waiting: [taskRow('t1', aurora)],
    assigned: [taskRow('t2', internal)],
    unread: {
      rows: [
        messageRow('m-dup-1', 't1', aurora),
        messageRow('m-dup-2', 't2', internal),
        messageRow('m-keep-1', 'm-keep-1', internal),
        messageRow('m-dismissed', 'm-dismissed', aurora, 3),
      ],
      more: false,
    },
    follow: [taskRow('t3', internal)],
    completed: [taskRow('t4', aurora)],
  }

  const all = triageOverview(data, null, new Map([['m-dismissed', 3]]))
  assert.deepEqual(
    all.unread.map((row) => row.id),
    ['m-keep-1']
  )
  assert.equal(all.mergedCount, 2)
  assert.deepEqual([...all.mergedThreads].toSorted(), ['t1', 't2'])
  assert.equal(defaultTriageTab(all), 'waiting')

  const onlyInternal = triageOverview(data, 'internal', new Map())
  assert.equal(onlyInternal.waiting.length, 0)
  assert.equal(onlyInternal.assigned.length, 1)
  assert.deepEqual(
    onlyInternal.unread.map((row) => row.id),
    ['m-keep-1']
  )
  assert.equal(onlyInternal.mergedCount, 1)
  assert.equal(defaultTriageTab(onlyInternal), 'assigned')
})

test('dismissed unread rows reappear when refreshed with a newer version', () => {
  const dismissed = new Map([['m1', 4]])
  const stale = triageOverview(
    {
      waiting: [],
      assigned: [],
      unread: { rows: [messageRow('m1', 'm1', internal, 4)], more: false },
      follow: [],
      completed: [],
    },
    null,
    dismissed
  )
  assert.equal(stale.unread.length, 0)

  const refreshed = triageOverview(
    {
      waiting: [],
      assigned: [],
      unread: { rows: [messageRow('m1', 'm1', internal, 5)], more: false },
      follow: [],
      completed: [],
    },
    null,
    dismissed
  )
  assert.deepEqual(
    refreshed.unread.map((row) => row.id),
    ['m1']
  )
})

test('defaultTriageTab falls back to the first non-empty section, or waiting when everything is clear', () => {
  const empty = triageOverview({ waiting: [], assigned: [], unread: { rows: [], more: false }, follow: [], completed: [] }, null, new Map())
  assert.equal(defaultTriageTab(empty), 'waiting')

  const onlyUnread = triageOverview(
    {
      waiting: [],
      assigned: [],
      unread: { rows: [messageRow('m1', 'm1', internal)], more: false },
      follow: [],
      completed: [],
    },
    null,
    new Map()
  )
  assert.equal(defaultTriageTab(onlyUnread), 'unread')
})
