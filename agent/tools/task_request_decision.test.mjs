import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { openDispatches } from '../../lib/dev-agent/records.ts'
import { INTERNAL } from '../../lib/spaces/identity.ts'
import { setLevel } from '../../lib/spaces/internal-agents.ts'
import { devTurns } from '../../lib/testing/dev-turns.mjs'
import { addColleague, createPilot } from '../../lib/testing/spaces.mjs'
import { createMember, testWorkspace } from '../../lib/testing/workspace.mjs'

const { db, team } = await testWorkspace({ channels: ['product'] })
const admin = { userId: await createMember(db, 'admin', { manager: true }), handle: 'admin', isAdmin: true }
const { callTool, giveTask, nextTurn, write } = await devTurns(db, admin)
const { taskFor } = await import('../../lib/tasks/actor.ts')
const { askForDecision, claimTask, unblockTask, withdrawRequest } = await import('../../lib/tasks/commands.ts')
const { answerDecision } = await import('../../lib/tasks/decision-answer.ts')
const { decisionHistory } = await import('../../lib/tasks/decisions.ts')
const { database } = await import('../lib/db.ts')
after(async () => {
  const agentDatabase = await database()
  await agentDatabase.$client.end()
})

const NOT_ASKED = { ok: false, error: 'This task is not waiting for a decision you asked for.' }
const PROPOSAL = { side: 'team', question: 'Publish the notes?', consequence: 'everyone will read them.' }

const taskOf = async (id) => {
  const { message } = await team.thread(id)
  return message.task
}
const ask = async (input, turn) => await callTool('task_request_decision', input, turn)
const history = async (id, space = INTERNAL) => {
  const versions = await decisionHistory(db, space, id)
  return versions.map(({ version, status, requestedBy }) => [version, status, requestedBy])
}
const answer = async (id, choice, detail = '', { decider = admin, space = INTERNAL } = {}) => {
  const [{ id: decision, version }] = await decisionHistory(db, space, id)
  const { actor } = await taskFor(decider, id)
  return await answerDecision(actor, decision, version, choice, detail)
}
const noWork = async () => {
  assert.deepEqual(await openDispatches(db, { limit: 1 }), [])
}

test('a decision that Dev asks stops its task until the contact answers, and the answer restarts Dev', async () => {
  const { id, turn } = await giveTask('product', 'Write the notes')
  assert.deepEqual(await ask(PROPOSAL, turn), { ok: true, version: 1, waitsFor: 'admin' })
  const { blocked } = await taskOf(id)
  assert.equal(blocked.kind, 'awaiting_approval')
  assert.deepEqual(await history(id), [[1, 'waiting', 'dev']])
  const { items } = await team.as('admin').inbox.items({ unread: true })
  assert.ok(items.find(({ thread }) => thread === id).reasons.includes('mention'))

  await write(id, 'Yes, proceed')
  const comment = await nextTurn()
  assert.equal(comment.auth.attributes.claimEpoch, undefined)
  assert.match(comment.context.at(-1), /is waiting for a formal decision, and this message does not restart it\.$/u)
  const { state } = await taskOf(id)
  assert.equal(state, 'blocked')

  assert.equal(await answer(id, 'limit', 'Only in the team channel'), 'resumed')
  const resumed = await nextTurn()
  assert.match(resumed.text, /^Decision v1 · Publish the notes\?\nProceed only within these limits — Only in the team channel$/u)
  assert.equal(resumed.auth.attributes.claimEpoch, '2')
  assert.deepEqual(await ask({ withdraw: true }, resumed), NOT_ASKED)
  const { state: working } = await taskOf(id)
  assert.equal(working, 'claimed')
  await noWork()
})

test('asked for changes, Dev proposes a new version without holding the task, then withdraws it and goes on', async () => {
  const { id, turn } = await giveTask('product', 'Rewrite the notes')
  await ask(PROPOSAL, turn)
  assert.equal(await answer(id, 'revise', 'Remove the prices'), 'revision')
  const revision = await nextTurn()
  assert.equal(revision.auth.attributes.claimEpoch, undefined)
  assert.match(revision.context.at(-1), /^@admin requested changes to the decision on task/u)

  const next = await ask({ ...PROPOSAL, question: 'Publish the notes without prices?' }, revision)
  assert.deepEqual(next, { ok: true, version: 2, waitsFor: 'admin' })
  assert.deepEqual(await ask({ withdraw: true }, revision), { ok: true })
  assert.deepEqual(await history(id), [
    [2, 'withdrawn', 'dev'],
    [1, 'revision', 'dev'],
  ])
  const resumed = await nextTurn()
  assert.equal(resumed.thread, id)
  assert.equal(resumed.auth.attributes.claimEpoch, '2')
  await noWork()
})

test('Dev asks the client side, whose contact cannot give it work, and the answer restarts it in the name of whoever gave the task', async () => {
  const { path, space, customer: anna } = await createPilot(db, 'Aurora', 'giulia', 'anna')
  const nora = await addColleague(db, space, 'nora')
  await setLevel(db, space.id, 'dev', 'team')
  const { id, turn } = await giveTask(path, 'Publish the price list', nora)
  assert.deepEqual(await ask({ ...PROPOSAL, side: 'client' }, turn), { ok: true, version: 1, waitsFor: 'anna' })
  const { items } = await team.as('anna').inbox.items({ unread: true })
  assert.ok(items.find(({ thread }) => thread === id).reasons.includes('mention'))

  const byAnna = { decider: anna, space: space.id }
  assert.equal(await answer(id, 'revise', 'Remove the prices', byAnna), 'revision')
  const revision = await nextTurn()
  assert.equal(revision.auth.attributes.userId, nora.userId)
  assert.deepEqual(revision.context, [
    `Space Aurora, channel #general (Read by Team and Aurora), thread ${id}.`,
    `@anna requested changes to the decision on task ${id}. Propose a new version or withdraw it with task_request_decision. You are working on behalf of @nora.`,
  ])
  await ask({ ...PROPOSAL, side: 'client', question: 'Publish the price list without prices?' }, revision)
  assert.equal(await answer(id, 'accept', '', byAnna), 'resumed')
  const resumed = await nextTurn()
  assert.equal(resumed.auth.attributes.userId, nora.userId)
  assert.equal(resumed.auth.attributes.claimEpoch, '2')
  assert.equal(
    resumed.context.at(-1),
    `@anna replied to the decision you requested for task ${id}. The task is already claimed in your name. You are working on behalf of @nora.`
  )
  assert.deepEqual(await history(id, space.id), [
    [2, 'resumed', 'dev'],
    [1, 'revision', 'dev'],
  ])
  assert.deepEqual(await callTool('task_complete', { result: 'Price list published' }, resumed), { ok: true })
  const { state } = await taskOf(id)
  assert.equal(state, 'completed')
  await noWork()
})

test('the client side of Internal cannot decide', async () => {
  const { id, turn } = await giveTask('product', 'Choose the date')
  assert.deepEqual(await ask({ ...PROPOSAL, side: 'client' }, turn), {
    ok: false,
    error: 'This party does not have a contact yet. You can ask a question.',
  })
  const { state } = await taskOf(id)
  assert.equal(state, 'claimed')
})

test('after a withdrawal by the manager Dev does not restart by itself', async () => {
  const { id, turn } = await giveTask('product', 'Prepare the price list')
  await ask(PROPOSAL, turn)
  const { actor, root } = await taskFor(admin, id)
  await assert.rejects(unblockTask(actor, root), { code: 'decision_pending' })
  await withdrawRequest(actor, root, root.task.epoch)
  const { state } = await taskOf(id)
  assert.equal(state, 'ready')
  await noWork()
})

test('Dev neither withdraws nor replaces a decision asked by someone else', async () => {
  const luca = { userId: await createMember(db, 'luca'), handle: 'luca' }
  const { task } = await team.as('admin').tasks.create('product', { text: 'Review the price list' })
  const { id } = task
  const run = async (change, input) => {
    const { actor, root } = await taskFor(luca, id)
    return await change(actor, root, input)
  }
  const { epoch } = await run(claimTask, 300)
  await run(askForDecision, { epoch, ...PROPOSAL })
  await write(id, '@dev what do you think?')
  const turn = await nextTurn()
  assert.deepEqual(await ask({ withdraw: true }, turn), NOT_ASKED)
  await answer(id, 'revise', 'Remove the prices')
  const refused = await ask({ ...PROPOSAL, question: 'Publish the notes without prices?' }, turn)
  assert.equal(refused.ok, false)
  assert.deepEqual(await history(id), [[1, 'revision', 'luca']])
  const { state } = await taskOf(id)
  assert.equal(state, 'blocked')
  await noWork()
})

test('Dev asks and withdraws only on a task of its own', async () => {
  const { id } = await team.as('admin').post('product', 'Shall we publish?')
  await write(id, '@dev what do you think?')
  const turn = await nextTurn()
  const refused = { ok: false, error: 'This thread has no task claimed by you.' }
  assert.deepEqual(await ask(PROPOSAL, turn), refused)
  assert.deepEqual(await ask({ withdraw: true }, turn), refused)
  const incomplete = await ask({ question: 'Publish?' }, turn)
  assert.deepEqual(incomplete, { ok: false, error: 'Provide side, question and consequence, or withdraw.' })
})
