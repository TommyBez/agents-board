import assert from 'node:assert/strict'
import { test } from 'node:test'

import { addColleague, connectIn } from '../testing/spaces.mjs'
import { INTERNAL_SPACE, sessionOf, testWorkspace } from '../testing/workspace.mjs'
import { DEFAULT_FIELDS } from './labels.ts'

const { db, team } = await testWorkspace({ channels: ['product'] })
const { convertToTask, planTasks } = await import('./web.ts')
const { taskFor } = await import('./actor.ts')
const { taskList } = await import('./queries.ts')

const EXPECTED = 'Three points, one per line'
const channel = 'product'
const luca = await addColleague(db, INTERNAL_SPACE, 'luca')
const { call } = await connectIn(db, INTERNAL_SPACE, luca, 'atlas')

const step = (changes) => ({ ...DEFAULT_FIELDS, key: 's1', text: 'Prepare the notes', expected: '', assignee: null, needs: [], ...changes })
const plan = async (clientId, ...steps) => await planTasks({ channel, clientId, steps }, await sessionOf(luca))

const conversation = async () => {
  const { id } = await team.as('elisa').post(channel, 'The notes are missing')
  return id
}

const promote = async (id, expected) => {
  const { actor, root } = await taskFor(luca, id)
  return await convertToTask(actor, root, { assignee: null, expected })
}

const reading = async (id) => {
  const session = await sessionOf(luca)
  const [{ items }, { root }] = await Promise.all([
    taskList(session, { channel: session.access.named(channel) }),
    call('read_thread', { id }),
  ])
  const { text, expected } = items.find((task) => task.id === id)
  return { text, onTheWeb: expected?.text ?? null, inBody: expected?.inBody ?? null, throughMcp: root.expectedResult ?? null }
}

test('the expected result of a task and of a promoted conversation is read the same way, from the web and through MCP', async () => {
  const written = { text: 'Prepare the notes', onTheWeb: EXPECTED, inBody: true, throughMcp: EXPECTED }
  const fromTheWeb = await plan('plan-expected', step({ expected: `  ${EXPECTED} ` }))
  const base = { text: 'Prepare the notes', expectedResult: EXPECTED }
  const { task: created } = await call('create_task', { channel, ...base })
  const { tasks } = await call('plan_tasks', { channel, tasks: [base] })
  await Array.fromAsync([fromTheWeb.id, created.id, tasks[0].id], async (id) => {
    assert.deepEqual(await reading(id), written)
  })

  const labeled = { text: 'The notes are missing', onTheWeb: EXPECTED, inBody: false, throughMcp: EXPECTED }
  const [byHand, byAgent] = [await conversation(), await conversation()]
  assert.deepEqual(await promote(byHand, ` ${EXPECTED} `), { ok: true, id: byHand })
  const { task: promoted } = await call('create_task', { thread: byAgent, expectedResult: EXPECTED })
  assert.equal(promoted.expectedResult, EXPECTED)
  await Array.fromAsync([byHand, byAgent], async (id) => {
    assert.deepEqual(await reading(id), labeled)
  })
})

test('the expected result is optional in Internal', async () => {
  const none = { onTheWeb: null, inBody: null, throughMcp: null }
  const { id } = await plan('plan-free', step({ expected: '  ' }))
  assert.deepEqual(await reading(id), { text: 'Prepare the notes', ...none })
  const promoted = await conversation()
  await promote(promoted, '')
  assert.deepEqual(await reading(promoted), { text: 'The notes are missing', ...none })
})

test('an expected result that does not fit creates no task', async () => {
  const tooLong = 'a'.repeat(241)
  const [byHand, byAgent] = [await conversation(), await conversation()]
  assert.deepEqual(await promote(byHand, tooLong), { ok: false, error: 'Write the expected result in at most 240 characters.' })
  const { error } = await call('create_task', { thread: byAgent, expectedResult: tooLong })
  assert.equal(error.code, 'invalid_request')
  const roots = await Promise.all([byHand, byAgent].map(async (id) => await team.thread(id)))
  assert.ok(roots.every(({ message }) => message.task === undefined))
  const full = step({ text: 'a'.repeat(600), expected: 'b'.repeat(600) })
  await assert.rejects(plan('plan-long', full), { code: 'assignment_too_long' })
})
