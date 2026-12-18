import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerClient, testWorkspace } from '../testing/workspace.mjs'
import { addClient, connectIn, createPilot } from '../testing/spaces.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })
const threadId = (url) => decodeURIComponent(new URL(url, 'http://localhost:3000').pathname.split('/').at(-1))

test(
  'a change of decider, deadline, instructions or assignment invalidates a decision, and only the resource owner can answer',
  async () => {
    const { humanActor } = await import('./actor.ts')
    const { assignRequest, handOver, requestAt } = await import('./work.ts')
    const { claimTask, completeTask } = await import('../tasks/commands.ts')
    const { answerDecision, decisionHistory } = await import('./decisions.ts')
    const { appointLead, changeStatus } = await import('./manage.ts')
    const { studio, space, customer, path } = await createPilot(db)
    const client = await humanActor(customer, path)
    const lead = await humanActor(studio, path)
    const alternate = await addClient(db, space, 'elena')
    const reviewer = await connectIn(db, space, studio, 'correzione')
    const work = async (key) => {
      const goal = { clientId: key, text: 'Rivedi la sezione 1', expected: 'Una bozza', project: '', due: '', to: reviewer.handle, files: [] }
      const id = threadId(await assignRequest(client, goal))
      const { claim } = await reviewer.call('claim_task', { id })
      const block = async (changes = {}) =>
        reviewer.call('block_task', {
          id,
          epoch: claim.epoch,
          reason: 'Includere il nome?',
          consequence: 'Lo vedranno i partecipanti.',
          ...changes,
        })
      const latest = async () => (await decisionHistory(space.id, id))[0]
      return { id, block, latest }
    }
    const { id, latest, block } = await work('change-lead')
    await assert.rejects(changeStatus(studio.userId, path, 'archived'), /incarichi aperti/)
    await block()
    const original = await latest()
    assert.equal(original.status, 'waiting')
    await appointLead(studio.userId, path, alternate.userId)
    await assert.rejects(answerDecision(client, original.id, 1, 'accept', ''))
    assert.equal((await latest()).status, 'superseded')
    const fail = await block({ epoch: original.epoch, replaces: 1 })
    assert.equal(fail.decision?.decider, 'elena', JSON.stringify(fail))
    const next = await latest()
    const decider = await humanActor(alternate, path)
    await db.query(`update space_decision set "expiresAt"=now()-interval '10 seconds' where id=$1`, [next.id])
    await assert.rejects(answerDecision(decider, next.id, next.version, 'accept', ''), { code: 'decision_stale' })
    assert.equal((await team.thread(id)).message.task.state, 'blocked')
    const ours = await block({ epoch: next.epoch, replaces: next.version, resourceOwner: 'team' })
    assert.equal(ours.decision.side, 'team')
    const internal = await latest()
    assert.equal(internal.handle, studio.handle)
    await assert.rejects(answerDecision(decider, internal.id, internal.version, 'accept', ''), /referente/)
    const before = (await team.thread(id)).message
    await team.as(customer.handle).edit(id, 'Un obiettivo diverso', { revision: before.revision })
    await assert.rejects(answerDecision(lead, internal.id, internal.version, 'accept', ''), { code: 'decision_stale' })
    assert.equal((await team.thread(id)).message.task.state, 'blocked')
    await block({ epoch: internal.epoch, replaces: internal.version, resourceOwner: 'team', reason: 'Procediamo con il nuovo obiettivo?' })
    assert.equal((await reviewer.call('read_thread', { id })).decision.side, 'team')
    const current = await latest()
    assert.equal(current.version, 4)
    assert.equal(await answerDecision(lead, current.id, current.version, 'accept', ''), 'resumed')
    assert.equal((await team.thread(id)).message.task.state, 'ready')
    const { epoch } = (await team.thread(id)).message.task
    const change = { reason: 'Cambio del revisore', to: studio.handle, expected: reviewer.handle }
    const reassign = async (input) => handOver(client, await requestAt(client, id, epoch), input)
    await reassign(change)
    await assert.rejects(reassign({ ...change, to: customer.handle }), { code: 'assignee_changed' })
    assert.equal((await reviewer.call('claim_task', { id })).error.code, 'task_assigned')
    await claimTask(lead, (await team.thread(id)).message, 300)
    await completeTask(lead, (await team.thread(id)).message, 'Controllo manuale')
    assert.equal((await team.thread(id)).message.task.result, 'Controllo manuale')
    await changeStatus(studio.userId, path, 'archived')
  },
)

test('an activity wait cannot return a message published after the connection was disabled', { timeout: 15000 }, async (t) => {
  const { studio, space, customer, path } = await createPilot(db, 'Boreale', 'remo', 'elisa')
  const { setConnection } = await import('./manage.ts')
  const reader = await connectIn(db, space, customer, 'reader', ['board:read'])
  const start = await team.as(studio.handle).post(path, { text: 'Before', noSync: true })
  const arrived = Promise.withResolvers()
  const original = team.as.bind(team)
  t.mock.method(team, 'as', (profile, options) => {
    const instance = original(profile, options)
    if (profile === reader.handle) {
      const wait = instance.wait.bind(instance)
      t.mock.method(instance, 'wait', (...args) => {
        arrived.resolve()
        return wait(...args)
      })
    }
    return instance
  })
  const waiting = reader.call('wait_for_activity', { channel: path, after: start.id, timeoutSeconds: 4 })
  await arrived.promise
  await setConnection(studio.userId, path, customer.userId, reader.clientId, false)
  await team.as(studio.handle).post(path, { text: 'New material', noSync: true })
  const result = await waiting
  assert.equal(result.error?.code, 'unauthorized', JSON.stringify(result))
  assert.doesNotMatch(JSON.stringify(result), /New material/)
})

test('a shared identity can reconnect after a revoked consent without moving between active connections', async () => {
  const { space, customer } = await createPilot(db, 'Luce', 'teresa', 'sara')
  const { bindConnection } = await import('../connections/consent.ts')
  const { upsertAgentIdentity, deleteIdentity } = await import('../mcp/identity.ts')
  const { revokeAgentAccess } = await import('../mcp/revocation.ts')
  const first = await connectIn(db, space, customer, 'writer')
  const current = { userId: customer.userId, userHandle: customer.handle, organizationId: space.id, agentName: 'writer', clientId: 'new-writer' }
  await registerClient(db, current.clientId)
  assert.equal(await bindConnection(customer.userId, current.clientId, { spaceId: space.id, purpose: 'Scrittura' }), true)
  await assert.rejects(upsertAgentIdentity(current), /another connection/)
  await deleteIdentity(customer.userId, first.handle)
  await assert.rejects(upsertAgentIdentity(current), /another connection/)
  await revokeAgentAccess({ userId: customer.userId, clientId: first.clientId })
  const restored = await upsertAgentIdentity(current)
  assert.equal(restored.profile, first.handle)
  await assert.rejects(upsertAgentIdentity({ ...current, agentName: 'another' }), /same agent name/)
  assert.equal((await first.call('whoami')).error.code, 'unauthorized')
})

test('a human response can reconcile a lost Board acknowledgement without publishing twice', async (t) => {
  const { humanActor } = await import('./actor.ts')
  const { assignRequest } = await import('./work.ts')
  const { answerDecision, deliverDecision, decisionHistory } = await import('./decisions.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Venere', 'diego', 'lucia')
  const actor = await humanActor(customer, path)
  const reviewer = await connectIn(db, space, studio, 'note')
  const id = threadId(
    await assignRequest(actor, {
      clientId: 'lost-receipt',
      text: 'Rileggi',
      expected: 'Due note',
      project: '',
      due: '',
      to: reviewer.handle,
      files: [],
    }),
  )
  const { claim } = await reviewer.call('claim_task', { id })
  await reviewer.call('block_task', { id, epoch: claim.epoch, reason: 'Includere il nome?', consequence: 'Lo vedranno i partecipanti.' })
  const [request] = await decisionHistory(space.id, id)
  const tasks = team.tasks
  const resume = tasks.unblock.bind(tasks)
  const interruption = t.mock.method(tasks, 'unblock', async (...args) => {
    await resume(...args)
    throw new Error('ack lost')
  })
  const state = await answerDecision(actor, request.id, request.version, 'limit', 'Solo iniziali')
  assert.equal(interruption.mock.calls.length, 1)
  interruption.mock.restore()
  assert.equal(state, 'answered')
  assert.equal((await team.thread(id)).message.task.state, 'ready')
  assert.equal(await deliverDecision(actor, request.id), 'resumed')
  assert.equal((await decisionHistory(space.id, id))[0].status, 'resumed')
  assert.equal((await team.thread(id)).replies.filter((row) => row.text.includes('Solo iniziali')).length, 1)
})

test('the team overview and shared space retain open work beyond the latest fifty conversations', async () => {
  const { space, studio, customer, path } = await createPilot(db, 'Carta', 'bianca', 'elena-carta')
  const { activity, teamOverview, visibleIn } = await import('./feed.ts')
  const { humanActor } = await import('./actor.ts')
  const { changeStatus } = await import('./manage.ts')
  const { assignRequest } = await import('./work.ts')
  const { claimTask, completeTask } = await import('../tasks/commands.ts')
  const client = await humanActor(customer, path)
  const owner = await humanActor(studio, path)
  const id = threadId(
    await assignRequest(client, {
      to: studio.handle,
      clientId: 'checks-old',
      text: 'Prima richiesta per Carta',
      expected: 'Una proposta',
      project: '',
      due: '',
      files: [],
    }),
  )
  const message = 'Domanda più recente'
  for (let i = 0; i < 51; i++) await client.board.post(path, { text: message + ' ' + i, noSync: true })
  const feed = await activity(owner)
  assert.ok(feed.older)
  assert.deepEqual(
    feed.items.filter((row) => visibleIn(row, 'ready')).map((row) => row.id),
    [id],
  )
  assert.ok((await teamOverview(studio, [space])).rows.some((row) => row.id === id))
  const search = await activity(owner, { search: 'recente' })
  assert.equal(
    search.items.some((row) => row.id === id),
    false,
  )
  await claimTask(owner, (await team.thread(id)).message, 300)
  await assert.rejects(changeStatus(studio.userId, path, 'archived'), /incarichi aperti/)
  assert.equal((await activity(owner)).items.filter((row) => row.id === id && row.state === 'claimed').length, 1)
  await completeTask(owner, (await team.thread(id)).message, 'Una proposta per Carta')
  const deliveries = (await teamOverview(studio, [space])).rows.filter((row) => row.id === id)
  assert.equal(deliveries.length, 1)
  assert.equal(deliveries[0].last, 'Una proposta per Carta')
  await changeStatus(studio.userId, path, 'archived')
  assert.deepEqual((await teamOverview(studio, [space])).rows, [])
})
