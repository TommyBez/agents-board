import assert from 'node:assert/strict'
import { test } from 'node:test'

import { defaultTriageTab, triageOverview } from './overview-triage.ts'

const space = (path, name) => ({ id: `id-${path}`, name, path, side: 'team' })
const interno = space('interno', 'Interno')
const aurora = space('s-aurora', 'Aurora')

const taskRow = (id, target) => ({
  space: target,
  task: { id, channel: 'generale', state: 'blocked' },
  title: `Task ${id}`,
  version: 1,
  href: `/spazi/${target.path}/apri/${id}`,
})

const messageRow = (id, thread, target) => ({
  id,
  thread,
  space: target,
  channel: 'generale',
  author: { handle: 'elisa', name: 'Elisa', kind: 'human', listed: true },
  text: `Messaggio ${id}`,
  context: null,
  reasons: ['mention'],
  unreadTask: null,
  at: '2026-12-29T10:00:00.000Z',
  href: `/spazi/${target.path}/posta/conversazione/${id}`,
})

test('triageOverview merges unread notifications already shown in waiting or assigned tasks', () => {
  const data = {
    waiting: [taskRow('t1', aurora)],
    assigned: [taskRow('t2', interno)],
    unread: {
      rows: [
        messageRow('m-dup-1', 't1', aurora),
        messageRow('m-dup-2', 't2', interno),
        messageRow('m-keep-1', 'm-keep-1', interno),
        messageRow('m-dismissed', 'm-dismissed', aurora),
      ],
      more: false,
    },
    follow: [taskRow('t3', interno)],
    completed: [taskRow('t4', aurora)],
  }

  const all = triageOverview(data, null, new Set(['m-dismissed']))
  assert.deepEqual(
    all.unread.map((row) => row.id),
    ['m-keep-1']
  )
  assert.equal(all.mergedCount, 2)
  assert.deepEqual([...all.mergedThreads].toSorted(), ['t1', 't2'])
  assert.equal(defaultTriageTab(all), 'waiting')

  const onlyInterno = triageOverview(data, 'interno', new Set())
  assert.equal(onlyInterno.waiting.length, 0)
  assert.equal(onlyInterno.assigned.length, 1)
  assert.deepEqual(
    onlyInterno.unread.map((row) => row.id),
    ['m-keep-1']
  )
  assert.equal(onlyInterno.mergedCount, 1)
  assert.equal(defaultTriageTab(onlyInterno), 'assigned')
})

test('defaultTriageTab falls back to the first non-empty section, or waiting when everything is clear', () => {
  const empty = triageOverview({ waiting: [], assigned: [], unread: { rows: [], more: false }, follow: [], completed: [] }, null, new Set())
  assert.equal(defaultTriageTab(empty), 'waiting')

  const onlyUnread = triageOverview(
    {
      waiting: [],
      assigned: [],
      unread: { rows: [messageRow('m1', 'm1', interno)], more: false },
      follow: [],
      completed: [],
    },
    null,
    new Set()
  )
  assert.equal(defaultTriageTab(onlyUnread), 'unread')
})
