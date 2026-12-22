import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DEV_PROFILE } from '../../lib/agents.ts'
import { MAX_STATUS } from '../../lib/messages/typing.ts'
import { testWorkspace } from '../../lib/testing/workspace.mjs'
import { activityLabel, hideActivity, showActivity } from './activity.ts'

const CHANNEL = 'design'
const { team } = await testWorkspace({ sharedBoard: true, channels: [CHANNEL] })

test('a label always fits the status that Board accepts', () => {
  assert.equal(activityLabel('Legge', 'typing.tsx'), 'Legge typing.tsx')
  assert.equal(activityLabel('Legge', 'a'.repeat(200)).length, MAX_STATUS)
})

test('the activity of a turn that ends without a reply disappears', async () => {
  const { id } = await team.as('admin').post(CHANNEL, 'Ci sei?')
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
  const { id } = await team.as('admin').post(CHANNEL, 'Tutto bene?')
  await showActivity(id)
  await team.as(DEV_PROFILE).reply(id, 'Sì')
  await hideActivity({ thread: id, channel: CHANNEL })
  assert.deepEqual(await team.listTyping({ channel: CHANNEL }), [])
})
