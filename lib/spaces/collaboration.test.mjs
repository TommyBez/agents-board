import assert from 'node:assert/strict'
import { test } from 'node:test'

import { refused } from '../testing/mcp.mjs'
import { pluck } from '../testing/pluck.mjs'
import { addClient, connectIn, createPilot } from '../testing/spaces.mjs'
import { expireDeliveryCheck } from '../testing/time.mjs'
import { testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './model.ts'

const { db, team, stateOf, accessOf } = await testWorkspace({ sharedBoard: true })
const { bindConnection } = await import('../connections/consent.ts')
const { beginCheck } = await import('../connections/receipt.ts')
const { humanActor } = await import('./actor.ts')
const { answerDecision, decisionHistory, deliverDecision } = await import('./decisions.ts')
const { changeStatus, removeMember } = await import('./manage.ts')

const checkSeenBy = async (call, tool = 'whoami') => {
  const { deliveryCheck } = await call(tool)
  return deliveryCheck && { checkId: deliveryCheck.checkId }
}

test('two customer spaces share a Board without sharing agent grants, files, people or decisions', async () => {
  const { studio, space, customer, path } = await createPilot(db)
  const guest = await addClient(db, space, 'bruno')
  const second = await createPilot(db, 'Boreale', 'mario', 'alba')
  const atlas = await connectIn(db, space, customer, 'atlante')
  const review = await connectIn(db, space, studio, 'revisione')
  const other = await connectIn(db, second.space, second.customer, 'atlante')
  const observer = await connectIn(db, space, guest, 'osservatore', ['board:read'])
  const [ca, sa, oa, observe] = [atlas, review, other, observer].map(({ call }) => call)
  assert.equal(observer.me.canWrite, false)
  assert.equal(await beginCheck(studio.userId, observer.clientId), false)
  assert.equal(await beginCheck(guest.userId, observer.clientId), true)
  const check = await checkSeenBy(observe)
  assert.ok(check.checkId)
  assert.deepEqual(await checkSeenBy(observe, 'get_briefing'), check)
  assert.equal(await checkSeenBy(ca, 'get_briefing'), undefined)
  await Array.fromAsync([ca, sa, oa], async (call) => {
    await refused(call('confirm_receipt', check), 'invalid_request')
  })
  await Array.fromAsync(['confirmed', 'repeated'], async (time) => {
    assert.partialDeepStrictEqual(await observe('confirm_receipt', check), { confirmed: true }, time)
  })
  assert.equal(await checkSeenBy(observe), undefined)
  assert.equal(await beginCheck(guest.userId, observer.clientId), true)
  await refused(observe('confirm_receipt', check), 'invalid_request')
  const secondCheck = await checkSeenBy(observe)
  await expireDeliveryCheck(db, observer.clientId)
  await refused(observe('confirm_receipt', secondCheck), 'invalid_request')
  const unwritable = { as: 'osservatore', channel: path, text: 'Cannot write', to: studio.handle, idempotencyKey: 'read-only' }
  const denied = await observer.send('tools/call', { name: 'post_message', arguments: unwritable })
  assert.equal(denied.status, 403)
  assert.match(await denied.text(), /insufficient_scope/u)
  const { threads } = await team.threads({ channel: path })
  assert.equal(threads.length, 0)
  const { allowed } = await accessOf(customer)
  assert.equal(allowed.size, 0)
  assert.equal(await bindConnection(studio.userId, review.clientId, { spaceId: INTERNAL, purpose: '' }), false)
  const { channels } = await ca('list_channels')
  assert.deepEqual(pluck(channels, 'name'), [path])
  assert.equal(atlas.me.space.side, 'client')
  assert.equal(review.me.space.side, 'team')
  assert.partialDeepStrictEqual(await sa('get_briefing'), { space: { side: 'team' } })
  const { people, agents } = await ca('list_people')
  const sides = people.map(({ handle, side }) => `${handle}: ${side}`)
  assert.deepEqual(sides.toSorted(), ['admin: team', 'bruno: client', 'giulia: client'])
  const assignable = agents.filter((agent) => agent.acceptsAssignments)
  assert.equal(assignable.length, 1)
  assert.partialDeepStrictEqual(assignable[0], { handle: review.handle, side: 'team' })
  await refused(ca('whoami', { as: 'different' }), 'invalid_as')
  await refused(ca('read_channel', { channel: second.path }), 'not_found')
  await refused(sa('read_channel', { channel: 'generale' }), 'not_found')
  await refused(ca('post_message', { channel: path, text: 'Ciao' }), 'invalid_request')
  const message = {
    channel: path,
    text: 'Albatros, puoi leggere la bozza?',
    to: review.handle,
    idempotencyKey: 'qa1',
    attachments: [{ name: 'bozza.txt', text: 'Solo per Aurora' }],
  }
  await Array.fromAsync(['dev', other.handle, 'mario'], async (to) => {
    await refused(ca('post_message', { ...message, to }), 'invalid_recipient')
  })
  const { message: posted } = await ca('post_message', message)
  await refused(oa('read_thread', { id: posted.id }), 'not_found')
  await refused(oa('read_attachment', { message: posted.id, attachment: posted.attachments[0].id }), 'not_found')
  assert.doesNotMatch(JSON.stringify(await oa('search_messages', { text: 'Albatros' })), /Albatros|bozza|giulia/u)
  assert.doesNotMatch(JSON.stringify(await oa('get_briefing')), /Albatros|bozza|giulia/u)
  const taskArgs = {
    channel: path,
    text: 'Controlla la bozza',
    assignTo: review.handle,
    expectedResult: 'Tre note',
    idempotencyKey: 'alpha-1',
  }
  await refused(ca('create_task', { ...taskArgs, expectedResult: undefined }), 'invalid_request')
  await refused(ca('create_task', { ...taskArgs, assignTo: other.handle }), 'invalid_assignee')
  await refused(sa('create_task', taskArgs), 'forbidden')
  const { task } = await ca('create_task', taskArgs)
  const { id } = task
  assert.partialDeepStrictEqual(await ca('create_task', taskArgs), { task: { id } })
  await refused(ca('claim_task', { id }), 'task_assigned')
  const { claimed, claim } = await sa('claim_task', { id })
  assert.equal(claimed, true)
  const { epoch } = claim
  await refused(sa('complete_task', { id, epoch: epoch + 1, result: 'wrong' }), 'claim_lost')
  const ask = { id, epoch, reason: 'Includiamo le novità beta?', consequence: 'Il team le leggerà.' }
  const hold = await sa('block_task', ask)
  assert.partialDeepStrictEqual(hold, { decision: { decider: 'giulia' }, task: { task: { state: 'blocked' } } })
  assert.partialDeepStrictEqual(await sa('block_task', ask), { decision: { version: 1 } })
  await ca('reply', { id, text: 'Approvo', idempotencyKey: 'yes' })
  const inputs = { text: 'Sì', set: { test: 'true' }, assignTo: 'admin', assignee: 'admin', needs: [], reason: 'Stop', answer: 'Ok' }
  await Array.fromAsync(
    ['edit_message', 'delete_message', 'label_message', 'reopen_task', 'cancel_task', 'unblock_task', 'assign_task', 'set_task_needs'],
    async (name) => {
      await refused(ca(name, { id, ...inputs }), 'forbidden')
    }
  )
  assert.equal(await stateOf(id), 'blocked')
  const [first] = await decisionHistory(space.id, id)
  const human = await humanActor(customer, path)
  await Array.fromAsync([studio, guest], async (person) => {
    await assert.rejects(answerDecision(await humanActor(person, path), first.id, 1, 'accept', ''), /referente/u)
  })
  await answerDecision(human, first.id, 1, 'revise', 'Quali sezioni?')
  assert.equal(await stateOf(id), 'blocked')
  const proposal = { ...ask, epoch: hold.task.task.epoch, replaces: 1, reason: 'Includo la sezione 3?' }
  await Array.fromAsync(['proposed', 'repeated'], async (time) => {
    assert.partialDeepStrictEqual(await sa('block_task', proposal), { decision: { version: 2, requiresHuman: true } }, time)
  })
  const { replies } = await team.thread(id)
  assert.equal(replies.filter((row) => row.text.includes('nuova proposta da valutare · v2')).length, 1)
  const [next] = await decisionHistory(space.id, id)
  await assert.rejects(answerDecision(human, first.id, 1, 'accept', ''))
  const offline = { reply: async () => await Promise.reject(new Error('board offline')) }
  const answer = async () => await answerDecision({ ...human, board: offline }, next.id, 2, 'limit', 'Solo funzioni stabili')
  const attempts = await Promise.allSettled([answer(), answer()])
  const saved = attempts.filter(({ status }) => status === 'fulfilled')
  assert.deepEqual(pluck(saved, 'value'), ['answered'])
  assert.equal(await stateOf(id), 'blocked')
  assert.equal(await deliverDecision(human, next.id), 'resumed')
  const read = await sa('read_thread', { id })
  assert.equal(read.decision.answer, 'Solo funzioni stabili')
  assert.equal(read.replies.filter((r) => r.text.includes('Solo funzioni stabili')).length, 1)
  const { claim: resumed } = await sa('claim_task', { id })
  const finished = await sa('complete_task', { id, epoch: resumed.epoch, result: 'Tre note pronte.' })
  assert.partialDeepStrictEqual(finished, { task: { task: { state: 'completed' } } })
  const { root } = await ca('read_thread', { id })
  assert.partialDeepStrictEqual(root.task, { state: 'completed', result: 'Tre note pronte.' })
  await changeStatus(studio.userId, path, 'paused')
  await refused(ca('list_channels'), 'unauthorized')
  await assert.rejects(human.shared.live())
  await changeStatus(studio.userId, path, 'active')
  await removeMember(studio.userId, path, customer.userId)
  await refused(ca('read_thread', { id }), 'unauthorized')
  await changeStatus(studio.userId, path, 'archived')
  await refused(sa('whoami'), 'unauthorized')
  assert.partialDeepStrictEqual(await oa('whoami'), { space: { channel: second.path } })
})
