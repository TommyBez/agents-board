import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INTERNAL } from './identity.ts'
import { testWorkspace } from '../testing/workspace.mjs'
import { addClient, connectIn, createPilot } from '../testing/spaces.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })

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
  const ca = atlas.call,
    sa = review.call,
    oa = other.call
  const { beginCheck } = await import('../connections/receipt.ts')
  const observer = await connectIn(db, space, guest, 'osservatore', ['board:read'])
  assert.equal(observer.me.canWrite, false)
  assert.equal(await beginCheck(studio.userId, observer.clientId), false)
  assert.equal(await beginCheck(guest.userId, observer.clientId), true)
  const { deliveryCheck } = await observer.call('whoami')
  assert.ok(deliveryCheck.checkId)
  assert.equal((await observer.call('get_briefing')).deliveryCheck.checkId, deliveryCheck.checkId)
  assert.equal((await ca('get_briefing')).deliveryCheck, undefined)
  const confirm = { checkId: deliveryCheck.checkId }
  for (const otherCall of [ca, sa, oa]) assert.equal((await otherCall('confirm_receipt', confirm)).error.code, 'invalid_request')
  assert.equal((await observer.call('confirm_receipt', confirm)).confirmed, true)
  assert.equal((await observer.call('confirm_receipt', confirm)).confirmed, true)
  assert.equal((await observer.call('whoami')).deliveryCheck, undefined)
  assert.equal(await beginCheck(guest.userId, observer.clientId), true)
  assert.equal((await observer.call('confirm_receipt', confirm)).error.code, 'invalid_request')
  const secondCheck = (await observer.call('whoami')).deliveryCheck
  await db.query(`update space_connection set "checkRequestedAt"=now()-interval '11 minutes' where "clientId"=$1`, [observer.clientId])
  assert.equal((await observer.call('confirm_receipt', { checkId: secondCheck.checkId })).error.code, 'invalid_request')
  const unwritable = { as: 'osservatore', channel: path, text: 'Cannot write', to: studio.handle, idempotencyKey: 'read-only' }
  const denied = await observer.send('tools/call', { name: 'post_message', arguments: unwritable })
  assert.equal(denied.status, 403)
  assert.match(await denied.text(), /insufficient_scope/)
  assert.equal((await team.threads({ channel: path })).threads.length, 0)
  const refused = async (call, name, args, code) => assert.equal((await call(name, args)).error?.code, code, name)
  assert.equal((await channelAccess(db, customer.userId, INTERNAL_SCOPE)).allowed.size, 0)
  assert.equal(await bindConnection(studio.userId, review.clientId, { spaceId: INTERNAL, purpose: '' }), false)
  assert.deepEqual(
    (await ca('list_channels')).channels.map((c) => c.name),
    [path],
  )
  const people = await ca('list_people')
  assert.equal(atlas.me.space.side, 'client')
  assert.equal(review.me.space.side, 'team')
  assert.equal((await sa('get_briefing')).space.side, 'team')
  assert.equal(people.agents.find((p) => p.handle === review.handle).side, 'team')
  assert.equal(people.people.find((p) => p.handle === customer.handle).side, 'client')
  assert.deepEqual(people.people.map((p) => p.handle).sort(), ['admin', 'bruno', 'giulia'])
  assert.deepEqual(
    people.agents.filter((a) => a.acceptsAssignments).map((a) => a.handle),
    [review.handle],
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
  for (const to of ['dev', other.handle, 'mario']) await refused(ca, 'post_message', { ...message, to }, 'invalid_recipient')
  const posted = await ca('post_message', message)
  assert.ok(posted.message?.id, JSON.stringify(posted))
  const id = posted.message.id
  await refused(oa, 'read_thread', { id }, 'not_found')
  await refused(oa, 'read_attachment', { message: id, attachment: posted.message.attachments[0].id }, 'not_found')
  assert.doesNotMatch(JSON.stringify(await oa('search_messages', { text: 'Albatros' })), /Albatros|bozza|giulia/)
  assert.doesNotMatch(JSON.stringify(await oa('get_briefing')), /Albatros|bozza|giulia/)
  const taskArgs = { channel: path, text: 'Controlla la bozza', assignTo: review.handle, expectedResult: 'Tre note', idempotencyKey: 'alpha-1' }
  await refused(ca, 'create_task', { ...taskArgs, expectedResult: undefined }, 'invalid_request')
  await refused(ca, 'create_task', { ...taskArgs, assignTo: other.handle }, 'invalid_assignee')
  await refused(sa, 'create_task', taskArgs, 'forbidden')
  const create = await ca('create_task', taskArgs)
  assert.ok(create.task?.id, JSON.stringify(create))
  const task = create.task.id
  assert.equal((await ca('create_task', taskArgs)).task.id, task)
  await refused(ca, 'claim_task', { id: task }, 'task_assigned')
  const start = await sa('claim_task', { id: task })
  assert.equal(start.claimed, true, JSON.stringify(start))
  const epoch = start.claim.epoch
  await refused(sa, 'complete_task', { id: task, epoch: epoch + 1, result: 'wrong' }, 'claim_lost')
  const ask = { id: task, epoch, reason: 'Includiamo le novità beta?', consequence: 'Il team le leggerà.' }
  const hold = await sa('block_task', ask)
  assert.equal(hold.decision?.decider, 'giulia', JSON.stringify(hold))
  assert.equal(hold.task.task.state, 'blocked')
  assert.equal((await sa('block_task', ask)).decision.version, 1)
  await ca('reply', { id: task, text: 'Approvo', idempotencyKey: 'yes' })
  for (const name of [
    'edit_message',
    'delete_message',
    'label_message',
    'reopen_task',
    'cancel_task',
    'unblock_task',
    'assign_task',
    'set_task_needs',
  ]) {
    const args = { id: task, text: 'Sì', set: { test: 'true' }, assignTo: 'admin', assignee: 'admin', needs: [], reason: 'Stop', answer: 'Ok' }
    await refused(ca, name, args, 'forbidden')
  }
  assert.equal((await team.thread(task)).message.task.state, 'blocked')
  const [first] = await decisionHistory(space.id, task)
  const human = await humanActor(customer, path)
  for (const person of [studio, guest]) {
    const actor = await humanActor(person, path)
    await assert.rejects(answerDecision(actor, first.id, 1, 'accept', ''), /referente/)
  }
  await answerDecision(human, first.id, 1, 'revise', 'Quali sezioni?')
  assert.equal((await team.thread(task)).message.task.state, 'blocked')
  const again = await sa('block_task', { ...ask, epoch: hold.task.task.epoch, replaces: 1, reason: 'Includo la sezione 3?' })
  assert.equal(again.decision?.version, 2, JSON.stringify(again))
  assert.equal(again.decision.requiresHuman, true)
  const repeated = await sa('block_task', { ...ask, epoch: hold.task.task.epoch, replaces: 1, reason: 'Includo la sezione 3?' })
  assert.equal(repeated.decision.version, 2)
  assert.equal((await team.thread(task)).replies.filter((row) => row.text.includes('nuova proposta da valutare · v2')).length, 1)
  const [next] = await decisionHistory(space.id, task)
  await assert.rejects(answerDecision(human, first.id, 1, 'accept', ''))
  const failing = {
    ...human,
    board: {
      reply: async () => {
        throw new Error('board offline')
      },
    },
  }
  const attempts = await Promise.allSettled([1, 2].map(() => answerDecision(failing, next.id, 2, 'limit', 'Solo funzioni stabili')))
  assert.deepEqual(
    attempts.filter((r) => r.status === 'fulfilled').map((r) => r.value),
    ['answered'],
  )
  assert.equal((await team.thread(task)).message.task.state, 'blocked')
  assert.equal(await deliverDecision(human, next.id), 'resumed')
  const read = await sa('read_thread', { id: task })
  assert.equal(read.decision.answer, 'Solo funzioni stabili')
  assert.equal(read.replies.filter((r) => r.text.includes('Solo funzioni stabili')).length, 1)
  const resume = await sa('claim_task', { id: task })
  assert.equal(resume.claimed, true, JSON.stringify(resume))
  const end = await sa('complete_task', { id: task, epoch: resume.claim.epoch, result: 'Tre note pronte.' })
  assert.equal(end.task?.task?.state, 'completed', JSON.stringify(end))
  assert.equal((await ca('read_thread', { id: task })).root.task.result, 'Tre note pronte.')
  await changeStatus(studio.userId, path, 'paused')
  await refused(ca, 'list_channels', {}, 'unauthorized')
  await assert.rejects(human.shared.live())
  await changeStatus(studio.userId, path, 'active')
  await removeMember(studio.userId, path, customer.userId)
  await refused(ca, 'read_thread', { id: task }, 'unauthorized')
  await changeStatus(studio.userId, path, 'archived')
  await refused(sa, 'whoami', {}, 'unauthorized')
  assert.equal((await oa('whoami')).space.channel, second.path)
})

test('a shared connection discovers only the tools it can call, and its prompts name no other one', async () => {
  const { connectRpc, rpcOver } = await import('../testing/mcp.mjs')
  const { mcpHandler } = await import('../mcp/server.ts')
  const { space, customer, studio } = await createPilot(db, 'Orione', 'responsabile', 'contatto')
  const internal = await connectRpc(db, 'interno-cliente', ['board:read', 'board:write'], mcpHandler)
  const all = new Map((await internal('tools/list')).tools.map((tool) => [tool.name, tool]))
  const client = await connectIn(db, space, customer, 'orione')
  const reader = await connectIn(db, space, customer, 'auditor', ['board:read'])
  const reviewer = await connectIn(db, space, studio, 'correttore')
  const offered = {}
  for (const connection of [client, reader, reviewer]) {
    const rpc = rpcOver(connection.send)
    const { tools } = await rpc('tools/list')
    const names = tools.map((tool) => tool.name)
    offered[connection.clientId] = new Map(tools.map((tool) => [tool.name, tool]))
    assert.deepEqual([...names].sort(), [...connection.me.space.tools].sort())
    const { prompts } = await rpc('prompts/list')
    const briefs = await Promise.all(prompts.map(({ name }) => rpc('prompts/get', { name, arguments: { id: '42' } })))
    const others = [...all.keys()].filter((name) => name.includes('_') && !names.includes(name))
    assert.ok(others.length)
    for (const text of briefs.map(({ messages }) => messages[0].content.text)) {
      assert.ok(names.some((name) => text.includes(name)))
      assert.deepEqual(others.filter((name) => text.includes(name)), [], connection.clientId)
    }
  }
  assert.ok(!offered[reader.clientId].has('create_task') && !offered[reviewer.clientId].has('create_task'))
  const create = offered[client.clientId].get('create_task').inputSchema
  for (const key of ['channel', 'text', 'expectedResult', 'assignTo', 'idempotencyKey']) assert.ok(create.required.includes(key), key)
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
  assert.ok((await rpc('tools/list')).tools.length)
  assert.deepEqual(await listIdentitiesOf(customer.userId), [])
})
