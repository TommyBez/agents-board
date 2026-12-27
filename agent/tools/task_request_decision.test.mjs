import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { openDispatches } from '../../lib/dev-agent/records.ts'
import { INTERNAL } from '../../lib/spaces/identity.ts'
import { setLevel } from '../../lib/spaces/internal-agents.ts'
import { devTurns } from '../../lib/testing/dev-turns.mjs'
import { addColleague, createPilot } from '../../lib/testing/spaces.mjs'
import { createMember, testWorkspace } from '../../lib/testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true, channels: ['prodotto'] })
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

const NOT_ASKED = { ok: false, error: 'Questo task non aspetta una decisione chiesta da te.' }
const PROPOSAL = { side: 'team', question: 'Pubblico le note?', consequence: 'le leggono tutti.' }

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

test('a decision that Dev asks stops its task until the referente answers, and the answer restarts Dev', async () => {
  const { id, turn } = await giveTask('prodotto', 'Scrivi le note')
  assert.deepEqual(await ask(PROPOSAL, turn), { ok: true, version: 1, waitsFor: 'admin' })
  const { blocked } = await taskOf(id)
  assert.equal(blocked.kind, 'awaiting_approval')
  assert.deepEqual(await history(id), [[1, 'waiting', 'dev']])
  const { items } = await team.as('admin').inbox.items({ unread: true })
  assert.ok(items.find(({ thread }) => thread === id).reasons.includes('mention'))

  await write(id, 'Sì, procedi')
  const comment = await nextTurn()
  assert.equal(comment.auth.attributes.claimEpoch, undefined)
  assert.match(comment.context.at(-1), /aspetta una decisione formale e questo messaggio non lo fa ripartire\.$/u)
  const { state } = await taskOf(id)
  assert.equal(state, 'blocked')

  assert.equal(await answer(id, 'limit', 'Solo nel canale del team'), 'resumed')
  const resumed = await nextTurn()
  assert.match(resumed.text, /^Decisione v1 · Pubblico le note\?\nProcedi solo entro questi limiti — Solo nel canale del team$/u)
  assert.equal(resumed.auth.attributes.claimEpoch, '2')
  assert.deepEqual(await ask({ withdraw: true }, resumed), NOT_ASKED)
  const { state: working } = await taskOf(id)
  assert.equal(working, 'claimed')
  await noWork()
})

test('asked for changes, Dev proposes a new version without holding the task, then withdraws it and goes on', async () => {
  const { id, turn } = await giveTask('prodotto', 'Riscrivi le note')
  await ask(PROPOSAL, turn)
  assert.equal(await answer(id, 'revise', 'Togli i prezzi'), 'revision')
  const revision = await nextTurn()
  assert.equal(revision.auth.attributes.claimEpoch, undefined)
  assert.match(revision.context.at(-1), /^@admin ha chiesto modifiche alla decisione del task/u)

  const next = await ask({ ...PROPOSAL, question: 'Pubblico le note senza prezzi?' }, revision)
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
  const { id, turn } = await giveTask(path, 'Pubblica il listino', nora)
  assert.deepEqual(await ask({ ...PROPOSAL, side: 'client' }, turn), { ok: true, version: 1, waitsFor: 'anna' })
  const { items } = await team.as('anna').inbox.items({ unread: true })
  assert.ok(items.find(({ thread }) => thread === id).reasons.includes('mention'))

  const byAnna = { decider: anna, space: space.id }
  assert.equal(await answer(id, 'revise', 'Togli i prezzi', byAnna), 'revision')
  const revision = await nextTurn()
  assert.equal(revision.auth.attributes.userId, nora.userId)
  assert.deepEqual(revision.context, [
    `Spazio Aurora, canale #generale (Lo leggono Team e Aurora), thread ${id}.`,
    `@anna ha chiesto modifiche alla decisione del task ${id}. Proponi una nuova versione o ritirala con task_request_decision. Lavori per conto di @nora.`,
  ])
  await ask({ ...PROPOSAL, side: 'client', question: 'Pubblico il listino senza prezzi?' }, revision)
  assert.equal(await answer(id, 'accept', '', byAnna), 'resumed')
  const resumed = await nextTurn()
  assert.equal(resumed.auth.attributes.userId, nora.userId)
  assert.equal(resumed.auth.attributes.claimEpoch, '2')
  assert.equal(
    resumed.context.at(-1),
    `@anna ha risposto alla decisione che avevi chiesto per il task ${id}. Il task è già preso a tuo nome. Lavori per conto di @nora.`
  )
  assert.deepEqual(await history(id, space.id), [
    [2, 'resumed', 'dev'],
    [1, 'revision', 'dev'],
  ])
  assert.deepEqual(await callTool('task_complete', { result: 'Listino pubblicato' }, resumed), { ok: true })
  const { state } = await taskOf(id)
  assert.equal(state, 'completed')
  await noWork()
})

test('the client side of Interno cannot decide', async () => {
  const { id, turn } = await giveTask('prodotto', 'Scegli la data')
  assert.deepEqual(await ask({ ...PROPOSAL, side: 'client' }, turn), {
    ok: false,
    error: 'Questa parte non ha ancora un referente. Puoi fare una domanda.',
  })
  const { state } = await taskOf(id)
  assert.equal(state, 'claimed')
})

test('after a withdrawal by the manager Dev does not restart by itself', async () => {
  const { id, turn } = await giveTask('prodotto', 'Prepara il listino')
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
  const { task } = await team.as('admin').tasks.create('prodotto', { text: 'Rivedi il listino' })
  const { id } = task
  const run = async (change, input) => {
    const { actor, root } = await taskFor(luca, id)
    return await change(actor, root, input)
  }
  const { epoch } = await run(claimTask, 300)
  await run(askForDecision, { epoch, ...PROPOSAL })
  await write(id, '@dev che ne pensi?')
  const turn = await nextTurn()
  assert.deepEqual(await ask({ withdraw: true }, turn), NOT_ASKED)
  await answer(id, 'revise', 'Togli i prezzi')
  const refused = await ask({ ...PROPOSAL, question: 'Pubblico le note senza prezzi?' }, turn)
  assert.equal(refused.ok, false)
  assert.deepEqual(await history(id), [[1, 'revision', 'luca']])
  const { state } = await taskOf(id)
  assert.equal(state, 'blocked')
  await noWork()
})

test('Dev asks and withdraws only on a task of its own', async () => {
  const { id } = await team.as('admin').post('prodotto', 'Pubblichiamo?')
  await write(id, '@dev che ne pensi?')
  const turn = await nextTurn()
  const refused = { ok: false, error: 'Questo thread non ha un task preso da te.' }
  assert.deepEqual(await ask(PROPOSAL, turn), refused)
  assert.deepEqual(await ask({ withdraw: true }, turn), refused)
  const incomplete = await ask({ question: 'Pubblico?' }, turn)
  assert.deepEqual(incomplete, { ok: false, error: 'Indica side, question e consequence, oppure withdraw.' })
})
