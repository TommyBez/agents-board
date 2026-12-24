import assert from 'node:assert/strict'
import { test } from 'node:test'

import { addClient, connectIn, createPilot } from '../testing/spaces.mjs'
import { expireDeliveryCheck } from '../testing/time.mjs'
import { testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './identity.ts'

const { db, team } = await testWorkspace({ sharedBoard: true })

const refused = async (call, name, args, code) => {
  const { error } = await call(name, args)
  assert.equal(error?.code, code, name)
}

const taskState = async (id) => {
  const { message } = await team.thread(id)
  return message.task.state
}

test('two customer spaces share a Board without sharing agent grants, files, people or decisions', async () => {
  const { humanActor } = await import('./actor.ts')
  const { answerDecision, decisionHistory, deliverDecision } = await import('./decisions.ts')
  const { changeStatus, removeMember } = await import('./manage.ts')
  const { bindConnection } = await import('../connections/consent.ts')
  const { channelAccess, INTERNAL_SCOPE } = await import('../channels/visibility.ts')
  const { studio, space, customer, path } = await createPilot(db)
  const guest = await addClient(db, space, 'bruno')
  const second = await createPilot(db, 'Boreale', 'mario', 'alba')
  const atlas = await connectIn(db, space, customer, 'atlante')
  const review = await connectIn(db, space, studio, 'revisione')
  const other = await connectIn(db, second.space, second.customer, 'atlante')
  const ca = atlas.call
  const sa = review.call
  const oa = other.call
  const { beginCheck } = await import('../connections/receipt.ts')
  const observer = await connectIn(db, space, guest, 'osservatore', ['board:read'])
  assert.equal(observer.me.canWrite, false)
  assert.equal(await beginCheck(studio.userId, observer.clientId), false)
  assert.equal(await beginCheck(guest.userId, observer.clientId), true)
  const { deliveryCheck } = await observer.call('whoami')
  assert.ok(deliveryCheck.checkId)
  const observerBriefing = await observer.call('get_briefing')
  assert.equal(observerBriefing.deliveryCheck.checkId, deliveryCheck.checkId)
  const clientBriefing = await ca('get_briefing')
  assert.equal(clientBriefing.deliveryCheck, undefined)
  const confirm = { checkId: deliveryCheck.checkId }
  await Array.fromAsync([ca, sa, oa], async (otherCall) => {
    await refused(otherCall, 'confirm_receipt', confirm, 'invalid_request')
  })
  const receipt = await observer.call('confirm_receipt', confirm)
  assert.equal(receipt.confirmed, true)
  const repeatedReceipt = await observer.call('confirm_receipt', confirm)
  assert.equal(repeatedReceipt.confirmed, true)
  const confirmedObserver = await observer.call('whoami')
  assert.equal(confirmedObserver.deliveryCheck, undefined)
  assert.equal(await beginCheck(guest.userId, observer.clientId), true)
  await refused(observer.call, 'confirm_receipt', confirm, 'invalid_request')
  const { deliveryCheck: secondCheck } = await observer.call('whoami')
  await expireDeliveryCheck(db, observer.clientId)
  await refused(observer.call, 'confirm_receipt', { checkId: secondCheck.checkId }, 'invalid_request')
  const unwritable = { as: 'osservatore', channel: path, text: 'Cannot write', to: studio.handle, idempotencyKey: 'read-only' }
  const denied = await observer.send('tools/call', { name: 'post_message', arguments: unwritable })
  assert.equal(denied.status, 403)
  assert.match(await denied.text(), /insufficient_scope/u)
  const { threads } = await team.threads({ channel: path })
  assert.equal(threads.length, 0)
  const { allowed } = await channelAccess(db, customer.userId, INTERNAL_SCOPE)
  assert.equal(allowed.size, 0)
  assert.equal(await bindConnection(studio.userId, review.clientId, { spaceId: INTERNAL, purpose: 'Bozze' }), false)
  const { channels } = await ca('list_channels')
  assert.deepEqual(
    channels.map((c) => c.name),
    [path]
  )
  const people = await ca('list_people')
  assert.equal(atlas.me.space.side, 'client')
  assert.equal(review.me.space.side, 'team')
  const teamBriefing = await sa('get_briefing')
  assert.equal(teamBriefing.space.side, 'team')
  assert.equal(people.agents.find((p) => p.handle === review.handle).side, 'team')
  assert.equal(people.people.find((p) => p.handle === customer.handle).side, 'client')
  assert.deepEqual(people.people.map((p) => p.handle).toSorted(), ['admin', 'bruno', 'giulia'])
  assert.deepEqual(
    people.agents.filter((a) => a.acceptsAssignments).map((a) => a.handle),
    [review.handle]
  )
  await refused(ca, 'whoami', { as: 'different' }, 'invalid_as')
  await refused(ca, 'read_channel', { channel: second.path }, 'not_found')
  await refused(sa, 'read_channel', { channel: 'generale' }, 'not_found')
  await refused(ca, 'post_message', { channel: path, text: 'Ciao' }, 'invalid_request')
  const message = {
    channel: path,
    text: 'Albatros, puoi leggere la bozza?',
    to: review.handle,
    idempotencyKey: 'qa1',
    attachments: [{ name: 'bozza.txt', text: 'Solo per Aurora' }],
  }
  await Array.fromAsync(['dev', other.handle, 'mario'], async (to) => {
    await refused(ca, 'post_message', { ...message, to }, 'invalid_recipient')
  })
  const posted = await ca('post_message', message)
  assert.ok(posted.message?.id, JSON.stringify(posted))
  const { id } = posted.message
  await refused(oa, 'read_thread', { id }, 'not_found')
  await refused(oa, 'read_attachment', { message: id, attachment: posted.message.attachments[0].id }, 'not_found')
  assert.doesNotMatch(JSON.stringify(await oa('search_messages', { text: 'Albatros' })), /Albatros|bozza|giulia/u)
  assert.doesNotMatch(JSON.stringify(await oa('get_briefing')), /Albatros|bozza|giulia/u)
  const taskArgs = {
    channel: path,
    text: 'Controlla la bozza',
    assignTo: review.handle,
    expectedResult: 'Tre note',
    idempotencyKey: 'alpha-1',
  }
  await refused(ca, 'create_task', { ...taskArgs, expectedResult: undefined }, 'invalid_request')
  await refused(ca, 'create_task', { ...taskArgs, assignTo: other.handle }, 'invalid_assignee')
  await refused(sa, 'create_task', taskArgs, 'forbidden')
  const create = await ca('create_task', taskArgs)
  assert.ok(create.task?.id, JSON.stringify(create))
  const task = create.task.id
  const createdAgain = await ca('create_task', taskArgs)
  assert.equal(createdAgain.task.id, task)
  await refused(ca, 'claim_task', { id: task }, 'task_assigned')
  const start = await sa('claim_task', { id: task })
  assert.equal(start.claimed, true, JSON.stringify(start))
  const { epoch } = start.claim
  await refused(sa, 'complete_task', { id: task, epoch: epoch + 1, result: 'wrong' }, 'claim_lost')
  const ask = { id: task, epoch, reason: 'Includiamo le novità beta?', consequence: 'Il team le leggerà.' }
  const hold = await sa('block_task', ask)
  assert.equal(hold.decision?.decider, 'giulia', JSON.stringify(hold))
  assert.equal(hold.task.task.state, 'blocked')
  const heldAgain = await sa('block_task', ask)
  assert.equal(heldAgain.decision.version, 1)
  await ca('reply', { id: task, text: 'Approvo', idempotencyKey: 'yes' })
  await Array.fromAsync(
    ['edit_message', 'delete_message', 'label_message', 'reopen_task', 'cancel_task', 'unblock_task', 'assign_task', 'set_task_needs'],
    async (name) => {
      const args = {
        id: task,
        text: 'Sì',
        set: { test: 'true' },
        assignTo: 'admin',
        assignee: 'admin',
        needs: [],
        reason: 'Stop',
        answer: 'Ok',
      }
      await refused(ca, name, args, 'forbidden')
    }
  )
  assert.equal(await taskState(task), 'blocked')
  const [first] = await decisionHistory(space.id, task)
  const human = await humanActor(customer, path)
  await Array.fromAsync([studio, guest], async (person) => {
    const actor = await humanActor(person, path)
    await assert.rejects(answerDecision(actor, first.id, 1, 'accept', ''), /referente/u)
  })
  await answerDecision(human, first.id, 1, 'revise', 'Quali sezioni?')
  assert.equal(await taskState(task), 'blocked')
  const again = await sa('block_task', { ...ask, epoch: hold.task.task.epoch, replaces: 1, reason: 'Includo la sezione 3?' })
  assert.equal(again.decision?.version, 2, JSON.stringify(again))
  assert.equal(again.decision.requiresHuman, true)
  const repeated = await sa('block_task', { ...ask, epoch: hold.task.task.epoch, replaces: 1, reason: 'Includo la sezione 3?' })
  assert.equal(repeated.decision.version, 2)
  const { replies } = await team.thread(task)
  assert.equal(replies.filter((row) => row.text.includes('nuova proposta da valutare · v2')).length, 1)
  const [next] = await decisionHistory(space.id, task)
  await assert.rejects(answerDecision(human, first.id, 1, 'accept', ''))
  const failing = {
    ...human,
    board: {
      reply: async () => await Promise.reject(new Error('board offline')),
    },
  }
  const attempts = await Promise.allSettled(
    [1, 2].map(async () => await answerDecision(failing, next.id, 2, 'limit', 'Solo funzioni stabili'))
  )
  assert.deepEqual(
    attempts.filter((r) => r.status === 'fulfilled').map((r) => r.value),
    ['answered']
  )
  assert.equal(await taskState(task), 'blocked')
  assert.equal(await deliverDecision(human, next.id), 'resumed')
  const read = await sa('read_thread', { id: task })
  assert.equal(read.decision.answer, 'Solo funzioni stabili')
  assert.equal(read.replies.filter((r) => r.text.includes('Solo funzioni stabili')).length, 1)
  const resume = await sa('claim_task', { id: task })
  assert.equal(resume.claimed, true, JSON.stringify(resume))
  const end = await sa('complete_task', { id: task, epoch: resume.claim.epoch, result: 'Tre note pronte.' })
  assert.equal(end.task?.task?.state, 'completed', JSON.stringify(end))
  const { root } = await ca('read_thread', { id: task })
  assert.equal(root.task.result, 'Tre note pronte.')
  await changeStatus(studio.userId, path, 'paused')
  await refused(ca, 'list_channels', {}, 'unauthorized')
  await assert.rejects(human.shared.live())
  await changeStatus(studio.userId, path, 'active')
  await removeMember(studio.userId, path, customer.userId)
  await refused(ca, 'read_thread', { id: task }, 'unauthorized')
  await changeStatus(studio.userId, path, 'archived')
  await refused(sa, 'whoami', {}, 'unauthorized')
  const { space: otherSpace } = await oa('whoami')
  assert.equal(otherSpace.channel, second.path)
})

test('a shared connection discovers only the tools it can call, and its prompts name no other one', async () => {
  const { connectRpc, rpcOver } = await import('../testing/mcp.mjs')
  const { mcpHandler } = await import('../mcp/server.ts')
  const { space, customer, studio } = await createPilot(db, 'Orione', 'responsabile', 'contatto')
  const internal = await connectRpc(db, 'interno-cliente', ['board:read', 'board:write'], mcpHandler)
  const { tools: internalTools } = await internal('tools/list')
  const all = new Map(internalTools.map((tool) => [tool.name, tool]))
  const client = await connectIn(db, space, customer, 'orione')
  const reader = await connectIn(db, space, customer, 'auditor', ['board:read'])
  const reviewer = await connectIn(db, space, studio, 'correttore')
  const offered = {}
  await Array.fromAsync([client, reader, reviewer], async (connection) => {
    const rpc = rpcOver(connection.send)
    const { tools } = await rpc('tools/list')
    const names = tools.map((tool) => tool.name)
    offered[connection.clientId] = new Map(tools.map((tool) => [tool.name, tool]))
    assert.deepEqual(
      names.toSorted((a, b) => a.localeCompare(b)),
      connection.me.space.tools.toSorted((a, b) => a.localeCompare(b))
    )
    const { prompts } = await rpc('prompts/list')
    const briefs = await Promise.all(prompts.map(async ({ name }) => await rpc('prompts/get', { name, arguments: { id: '42' } })))
    const others = [...all.keys()].filter((name) => name.includes('_') && !names.includes(name))
    assert.ok(others.length)
    for (const text of briefs.map(({ messages }) => messages[0].content.text)) {
      assert.ok(names.some((name) => text.includes(name)))
      assert.deepEqual(
        others.filter((name) => text.includes(name)),
        [],
        connection.clientId
      )
    }
  })
  assert.ok(!offered[reader.clientId].has('create_task') && !offered[reviewer.clientId].has('create_task'))
  const create = offered[client.clientId].get('create_task').inputSchema
  for (const key of ['channel', 'text', 'expectedResult', 'assignTo', 'idempotencyKey']) {
    assert.ok(create.required.includes(key), key)
  }
  for (const key of ['needs', 'thread', 'claim']) {
    assert.ok(all.get('create_task').inputSchema.properties[key], key)
    assert.equal(create.properties[key], undefined, key)
  }
})

test('listing the tools of a shared space does not create an agent profile', async () => {
  const { authorizedRpc } = await import('../testing/mcp.mjs')
  const { grantAccess } = await import('../testing/workspace.mjs')
  const { mcpHandler } = await import('../mcp/server.ts')
  const { listIdentitiesOf } = await import('../mcp/identity.ts')
  const { space, customer } = await createPilot(db, 'Vega', 'sofia', 'irene')
  const rpc = await authorizedRpc(await grantAccess(db, customer.userId, 'vega-client', space.id), mcpHandler)
  const { tools } = await rpc('tools/list')
  assert.ok(tools.length)
  assert.deepEqual(await listIdentitiesOf(customer.userId), [])
})
