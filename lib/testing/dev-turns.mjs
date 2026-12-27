import assert from 'node:assert/strict'

import { openDispatches } from '../dev-agent/records.ts'
import { sessionOf } from './workspace.mjs'

export const devTurns = async (db, admin) => {
  const { postMessage } = await import('../messages/send.ts')
  const { taskFor } = await import('../tasks/actor.ts')
  const { assignTask } = await import('../tasks/commands.ts')
  const { deliver } = await import('../../agent/lib/handoff.ts')
  const session = await sessionOf(admin)
  let messages = 0
  let calls = 0

  const nextTurn = async () => {
    const [dispatch] = await openDispatches(db, { limit: 1 })
    const turns = []
    const to = (_channel, { thread }) => ({
      send: (text, options) => {
        turns.push({ thread, text, ...options })
      },
    })
    assert.deepEqual(await deliver(to, dispatch.id), { status: 'started' })
    return turns[0]
  }

  return {
    nextTurn,
    write: async (thread, text) => {
      messages += 1
      await postMessage(session, { thread }, { id: `scritto-${messages}`, text, files: [] })
    },
    giveTask: async (channel, text) => {
      const { team } = await import('../board.ts')
      const { task } = await team.as(admin.handle).tasks.create(channel, { text, noSync: true })
      const { actor, root } = await taskFor(admin, task.id)
      await assignTask(actor, root, 'dev')
      return { id: task.id, turn: await nextTurn() }
    },
    callTool: async (tool, input, { auth }) => {
      const { default: definition } = await import(`../../agent/tools/${tool}.ts`)
      calls += 1
      return await definition.execute(definition.inputSchema.parse(input), {
        callId: `call-${calls}`,
        session: { id: 'session', auth: { current: auth } },
      })
    },
  }
}
