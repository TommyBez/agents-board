import assert from 'node:assert/strict'
import { after, mock, test } from 'node:test'

import { and, eq } from 'drizzle-orm'

import { authorizedTurn } from '../../agent/lib/session.ts'
import { devAgentDispatch } from '../db/schema.ts'
import { setLevel } from '../spaces/internal-agents.ts'
import { devTurns } from '../testing/dev-turns.mjs'
import { addColleague, connectIn, createPilot } from '../testing/spaces.mjs'
import { createMember, INTERNAL_SPACE, sessionOf, testWorkspace } from '../testing/workspace.mjs'
import { openDispatches } from './records.ts'

const { db, team } = await testWorkspace({ channels: ['product'] })
const { settleInternalAgents } = await import('../spaces/departure.ts')
const { changeStatus, removeMember } = await import('../spaces/manage.ts')
const { changeMemberAccess } = await import('../accounts/suspension.ts')
const { postMessage } = await import('../messages/send.ts')
const { taskFor } = await import('../tasks/actor.ts')
const { assignTask, retryTask } = await import('../tasks/commands.ts')
const { database } = await import('../../agent/lib/db.ts')
const { deliver } = await import('../../agent/lib/handoff.ts')
const { finishTurn } = await import('../../agent/lib/turn.ts')
const { default: guard } = await import('../../agent/hooks/cancel-turns-without-standing.ts')
after(async () => {
  const agentDatabase = await database()
  await agentDatabase.$client.end()
})
for (const level of ['error', 'warn']) {
  mock.method(console, level, () => {})
}

const manager = { userId: await createMember(db, 'manager', { manager: true }), handle: 'manager' }
const { studio: administrator, space: aurora, customer, path } = await createPilot(db)
const luca = await addColleague(db, aurora, 'luca')
const { callTool, giveTask, nextTurn } = await devTurns(db, administrator)

const Internal = { space: INTERNAL_SPACE, channel: 'product', manager }
const Aurora = { space: aurora, channel: path, manager: administrator }

const stateOf = async (id) => {
  const { message } = await team.thread(id)
  const { state, for: assignee } = message.task
  return [state, assignee?.split('+').at(-1) ?? null]
}

const newTask = async (author, channel, options) => {
  const { task } = await team.as(author.handle).tasks.create(channel, { text: 'Review the draft', noSync: true, ...options })
  return task.id
}

const change = async (person, id, command, ...input) => {
  const { actor, root } = await taskFor(person, id)
  return await command(actor, root, ...input)
}

const askersOf = async (threadId) => {
  const pending = and(eq(devAgentDispatch.threadId, threadId), eq(devAgentDispatch.status, 'pending'))
  const rows = await db.select().from(devAgentDispatch).where(pending)
  return rows.map(({ userId }) => userId)
}

const lower =
  (level) =>
  async ({ space }) => {
    await setLevel(db, space.id, 'dev', level)
    assert.equal(await settleInternalAgents(space), true)
  }
const TAKEN_BACK = [
  ['ready', null],
  ['ready', null],
  ['blocked', null],
]
const KEPT = [
  ['claimed', 'dev'],
  ['ready', 'dev'],
  ['blocked', 'dev'],
]
const LOSSES = [
  { when: 'the level goes down', lose: lower('administrator'), tasks: TAKEN_BACK, keepsSchedules: true },
  { when: 'Dev is disabled', lose: lower('disabled'), tasks: TAKEN_BACK, keepsSchedules: false },
  {
    when: 'the person is removed',
    lose: async (place, { userId }) => {
      assert.equal(await removeMember(place.manager.userId, place.space.path, userId), true)
    },
    tasks: TAKEN_BACK,
    keepsSchedules: true,
  },
  {
    when: 'the person is suspended',
    lose: async (_place, { userId }) => {
      assert.deepEqual(await changeMemberAccess(userId, 'suspend'), { ok: true })
    },
    tasks: KEPT,
    keepsSchedules: true,
  },
  {
    when: 'the space is paused',
    lose: async (place) => {
      await changeStatus(place.manager.userId, place.space.path, 'paused')
    },
    recover: async (place) => {
      await changeStatus(place.manager.userId, place.space.path, 'active')
    },
    tasks: KEPT,
    keepsSchedules: false,
  },
]

const reasonsToStop = async ({ auth }) => {
  const reasons = []
  const cancel = (reason) => {
    reasons.push(reason)
  }
  await guard.events['model.requested']({}, { session: { id: 'session', auth: { current: auth } }, cancel })
  return reasons
}

const checkKeptTasks = async ([working, queued], turn) => {
  await finishTurn(authorizedTurn(turn.auth), 'cancelled')
  assert.deepEqual(await stateOf(working), ['ready', 'dev'])
  await Array.fromAsync([working, queued], async (id) => {
    await change(administrator, id, retryTask)
    const { thread, auth } = await nextTurn()
    assert.deepEqual([thread, auth.attributes.userId], [id, administrator.userId])
  })
}

const checkLoss = async (place, giver, { lose, recover, tasks, keepsSchedules }) => {
  const { space, channel } = place
  await setLevel(db, space.id, 'dev', 'team')
  const { id: working, turn } = await giveTask(channel, 'Update the price list', giver)
  const { id: stopped, turn: asking } = await giveTask(channel, 'Update the copy', giver)
  assert.deepEqual(await callTool('task_block', { question: 'Which copy?' }, asking), { ok: true })
  const queued = await newTask(giver, channel)
  await change(giver, queued, assignTask, 'dev')
  const { id: reminder } = await team.as('dev').schedule(channel, { text: 'Reminder', in: '1d' })
  assert.deepEqual(await reasonsToStop(turn), [])

  await lose(place, giver)
  const reasons = await reasonsToStop(turn)
  assert.equal(reasons.length, 1)
  assert.match(reasons[0], /^The person who gave you this work can no longer/u)
  assert.deepEqual(await Array.fromAsync([working, queued, stopped], stateOf), tasks)
  const schedules = await team.schedules({})
  assert.equal(
    schedules.some(({ id }) => id === reminder),
    keepsSchedules
  )
  await Array.fromAsync(await openDispatches(db, { limit: 10 }), async ({ id }) => {
    const { status } = await deliver(() => assert.fail('a turn started for a person without standing'), id)
    assert.equal(status, 'skipped')
  })

  await recover?.(place)
  if (tasks === KEPT) {
    await checkKeptTasks([working, queued], turn)
  }
}

for (const [where, place] of Object.entries({ Internal, 'a client space': Aurora })) {
  for (const [index, loss] of LOSSES.entries()) {
    if (place === Aurora || !loss.recover) {
      test(`when ${loss.when} the running turn stops and the tasks and schedules of Dev follow the plan, in ${where}`, async () => {
        const giver = await addColleague(db, place.space, `${place.space.id === INTERNAL_SPACE.id ? 'internal' : 'client'}-${index}`)
        await checkLoss(place, giver, loss)
      })
    }
  }
}

const held = async (channel) => {
  const { principal } = await team.me()
  const id = await newTask(luca, channel, { for: `${principal}+dev` })
  return { id, claim: await team.as('dev').tasks.claim(id) }
}

const stoppedByQuestion = async (channel) => {
  const { id, claim } = await held(channel)
  await claim.block('Which version?', { kind: 'needs_input' })
  return id
}

const failed = async (channel) => {
  const { id, claim } = await held(channel)
  await claim.fail('I cannot')
  return id
}

const unlessRefused = async (asking, code = 'dev_takes_no_work') => {
  try {
    await asking
  } catch (error) {
    assert.equal(error.code, code)
  }
}

const say = async (person, { space, channel }, text, thread) => {
  const target = thread === undefined ? { channel: channel === path ? 'general' : channel } : { thread }
  const { id } = await postMessage(await sessionOf(person, space.path), target, { id: crypto.randomUUID(), text, files: [] })
  return thread ?? id
}

const BY_PERSON = {
  mention: async (person, place) => await say(person, place, '@dev review it?'),
  assign: async (person, { channel }) => {
    const id = await newTask(person, channel)
    await unlessRefused(change(person, id, assignTask, 'dev'))
    return id
  },
  answer: async (person, place) => await say(person, place, 'The second', await stoppedByQuestion(place.channel)),
  retry: async (person, { channel }) => {
    const id = await failed(channel)
    await unlessRefused(change(person, id, retryTask), 'task_not_owned')
    return id
  },
}

const refusedTo = async ({ call }, tool, input) => {
  const { error } = await call(tool, input)
  assert.equal(error.code, 'dev_task')
  return input.id
}

const BY_AGENT = {
  mention: async (agent, { channel }) => {
    const { message } = await agent.call('post_message', { channel: channel === path ? 'general' : channel, text: '@dev review it?' })
    return message.id
  },
  assign: async (agent, { channel }) => await refusedTo(agent, 'assign_task', { id: await newTask(luca, channel), assignTo: 'dev' }),
  answer: async (agent, { channel }) => {
    const id = await stoppedByQuestion(channel)
    await agent.call('reply', { id, text: 'The second' })
    return id
  },
  retry: async (agent, { channel }) => {
    const id = await failed(channel)
    const { task } = await agent.call('reopen_task', { id })
    assert.equal(task.task.assignee, null)
    return id
  },
}

const checkLevels = async (place, people, expected) => {
  const agent = await connectIn(db, place.space, luca, 'review')
  await Array.fromAsync(Object.entries(expected), async ([level, givers]) => {
    await setLevel(db, place.space.id, 'dev', level)
    await Array.fromAsync(Object.keys(BY_PERSON), async (way) => {
      await Array.fromAsync(people, async (person) => {
        const signed = await askersOf(await BY_PERSON[way](person, place))
        assert.deepEqual(signed, givers.includes(person) ? [person.userId] : [], `${level}: ${way} by ${person.handle}`)
      })
      assert.deepEqual(await askersOf(await BY_AGENT[way](agent, place)), [], `${level}: ${way} by the agent of luca`)
    })
  })
}

test('each level decides who mentions, assigns, answers and retries Dev in Internal, never an agent', async () => {
  const everyone = [administrator, manager, luca]
  await checkLevels(Internal, everyone, { disabled: [], administrator: [administrator], team: everyone, everyone })
})

test('each level decides who mentions, assigns, answers and retries Dev in a client space, never an agent', async () => {
  const everyone = [administrator, luca, customer]
  await checkLevels(Aurora, everyone, { disabled: [], administrator: [administrator], team: [administrator, luca], everyone })
})
