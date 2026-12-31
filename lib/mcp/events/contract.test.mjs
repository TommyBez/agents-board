import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../../spaces/identity.ts'
import { createMember, grantAccess, storeSubscription, testWorkspace } from '../../testing/workspace.mjs'

const { db } = await testWorkspace()

test('subscription filters select the same subscriptions in memory and in the SQL prefilter', async () => {
  const { MESSAGE_POSTED, TASK_CHANGED, matches, prefilter } = await import('./contract.ts')
  const drizzle = await import('drizzle-orm')
  const { db: app } = await import('../../db/index.ts')
  const { mcpEventSubscription: subscriptions } = await import('../../db/schema.ts')
  const userId = await createMember(db, 'prefilter')
  const { clientId } = await grantAccess(db, userId, 'client-prefilter', INTERNAL)
  const filters = {
    [MESSAGE_POSTED]: {
      posts: {},
      internalOnly: { space: INTERNAL },
      otherSpace: { space: 's-other' },
      design: { channel: 'design' },
      other: { channel: 'other' },
      root: { thread_id: 'root' },
      elsewhere: { thread_id: 'elsewhere' },
      roots: { roots_only: true },
      designRoots: { channel: 'design', roots_only: true },
    },
    [TASK_CHANGED]: {
      tasks: {},
      designTasks: { channel: 'design' },
      rootTask: { thread_id: 'root' },
      ready: { state: 'ready' },
      claimed: { state: 'claimed' },
      designReady: { channel: 'design', state: 'ready' },
    },
  }
  const stored = Object.entries(filters).flatMap(([name, list]) => Object.entries(list).map(([id, args]) => ({ id, name, args })))
  await Promise.all(
    stored.map(async (subscription) => {
      await storeSubscription(db, { userId, clientId, ...subscription })
    })
  )
  const common = { change_id: 'evt', space: INTERNAL, channel_name: 'design', message_id: 'reply', created_at: 0 }
  const cases = [
    [
      { name: MESSAGE_POSTED, data: { ...common, thread_id: 'root', message_id: 'root', is_root: true } },
      ['posts', 'internalOnly', 'design', 'root', 'roots', 'designRoots'],
    ],
    [{ name: MESSAGE_POSTED, data: { ...common, thread_id: 'root', is_root: false } }, ['posts', 'internalOnly', 'design', 'root']],
    [
      { name: MESSAGE_POSTED, data: { ...common, channel_name: 'other', thread_id: 'elsewhere', is_root: true } },
      ['posts', 'internalOnly', 'other', 'elsewhere', 'roots'],
    ],
    [
      { name: TASK_CHANGED, data: { ...common, thread_id: 'root', message_id: 'root', kind: 'task.ready', state: 'ready' } },
      ['tasks', 'designTasks', 'rootTask', 'ready', 'designReady'],
    ],
    [
      { name: TASK_CHANGED, data: { ...common, thread_id: 'task', message_id: 'task', kind: 'task.claimed', state: 'claimed' } },
      ['tasks', 'designTasks', 'claimed'],
    ],
  ]
  await Promise.all(
    cases.map(async ([notice, expected]) => {
      const rows = await app
        .select({ id: subscriptions.id })
        .from(subscriptions)
        .where(drizzle.and(drizzle.eq(subscriptions.name, notice.name), prefilter(notice)))
      const label = JSON.stringify(notice)
      assert.deepEqual(
        rows.map(({ id }) => id).toSorted((a, b) => a.localeCompare(b)),
        expected.toSorted((a, b) => a.localeCompare(b)),
        label
      )
      const accepted = stored.filter(({ name, args }) => name === notice.name && matches(args, notice)).map(({ id }) => id)
      assert.deepEqual(
        accepted.toSorted((a, b) => a.localeCompare(b)),
        expected.toSorted((a, b) => a.localeCompare(b)),
        label
      )
    })
  )
})
