import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DEV_PROFILE } from '../../lib/agents.ts'
import { ACTIVITY_REPEAT_MS } from '../../lib/dev-agent/timing.ts'
import { MAX_STATUS } from '../../lib/messages/typing.ts'
import { testWorkspace } from '../../lib/testing/workspace.mjs'
import { activityLabel, hideActivity, keepActivity, showActivity, stopActivity } from './activity.ts'

const CHANNEL = 'design'
const { team } = await testWorkspace({ channels: [CHANNEL] })

test('a label always fits the status that Board accepts', () => {
  assert.equal(activityLabel('Reads', 'typing.tsx'), 'Reads typing.tsx')
  assert.equal(activityLabel('Reads', 'a'.repeat(200)).length, MAX_STATUS)
})

test('the activity of a turn that ends without a reply disappears', async () => {
  const { id } = await team.as('admin').post(CHANNEL, 'Are you there?')
  const active = async () => await team.listTyping({ channel: CHANNEL })
  await showActivity(id)
  const [shown] = await active()
  assert.equal(shown.thread, id)
  const watched = AbortSignal.timeout(10_000)
  await hideActivity({ thread: id, channel: CHANNEL })
  for await (const items of team.listTyping({ channel: CHANNEL }, { signal: watched })) {
    if (!items.length) {
      break
    }
  }
  assert.deepEqual(await active(), [])
})

test('a reply already ended the activity, so the end of the turn does not show it again', async () => {
  const { id } = await team.as('admin').post(CHANNEL, 'All good?')
  await showActivity(id)
  await team.as(DEV_PROFILE).reply(id, 'Yes')
  await hideActivity({ thread: id, channel: CHANNEL })
  assert.deepEqual(await team.listTyping({ channel: CHANNEL }), [])
})

test('a step longer than the lease stays visible until it ends', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const { id } = await team.as('admin').post(CHANNEL, 'How much is left?')
  const dev = team.as(DEV_PROFILE)
  const statusBecomes = async (status, within = 5000) => {
    for await (const [shown] of team.listTyping({ channel: CHANNEL }, { signal: AbortSignal.timeout(within) })) {
      if (shown?.status === status) {
        return true
      }
    }
    return false
  }

  await keepActivity('call', id, 'Runs a command')
  assert.ok(await statusBecomes('Runs a command'))
  await dev.typing(id, 'Expiring')
  t.mock.timers.tick(ACTIVITY_REPEAT_MS)
  assert.ok(await statusBecomes('Runs a command'))

  stopActivity('call')
  await dev.reply(id, 'Yes')
  t.mock.timers.tick(ACTIVITY_REPEAT_MS)
  assert.equal(await statusBecomes('Runs a command', 1000), false)
})
