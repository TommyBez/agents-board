import assert from 'node:assert/strict'
import { test } from 'node:test'

import { reached, refused } from '../testing/mcp.mjs'
import { pluck } from '../testing/pluck.mjs'
import { addClient, assign, connectIn, createPilot } from '../testing/spaces.mjs'
import { expireDecision } from '../testing/time.mjs'
import { registerClient, suspend, testWorkspace } from '../testing/workspace.mjs'

const { db, team, rootOf, stateOf } = await testWorkspace({ sharedBoard: true })
const { bindConnection } = await import('../connections/consent.ts')
const { deleteIdentity, upsertAgentIdentity } = await import('../mcp/identity.ts')
const { revokeAgentAccess } = await import('../connections/revoke.ts')
const { claimTask, completeTask } = await import('../tasks/commands.ts')
const { humanActor } = await import('./actor.ts')
const { answerDecision, decisionHistory, deliverDecision } = await import('./decisions.ts')
const { activity, FEED_FILTERS, teamOverview } = await import('./feed.ts')
const { appointLead, changeStatus, removeMember, setConnection } = await import('./manage.ts')
const { handOver, requestAt } = await import('./work.ts')

const QUESTION = { reason: 'Includere il nome?', consequence: 'Lo vedranno i partecipanti.' }

const accept = async (actor, { id, version }) => await answerDecision(actor, id, version, 'accept', '')

const decisionOn = async (space, id) => {
  const [latest] = await decisionHistory(space.id, id)
  return latest
}

const askedIn = async (name) => {
  const suffix = name.toLowerCase()
  const pilot = await createPilot(db, name, `capo-${suffix}`, `cliente-${suffix}`)
  const { studio, space, customer, path } = pilot
  const client = await humanActor(customer, path)
  const reviewer = await connectIn(db, space, studio, 'revisione')
  const id = await assign(client, reviewer.handle, { clientId: name, text: 'Rileggi', expected: 'Due note' })
  const { claim } = await reviewer.call('claim_task', { id })
  await reviewer.call('block_task', { id, epoch: claim.epoch, ...QUESTION })
  return { ...pilot, client, reviewer, id, request: await decisionOn(space, id) }
}

const answeredButNotDelivered = async (t, name, choice = 'accept') => {
  const pilot = await askedIn(name)
  const { client, request } = pilot
  const outage = t.mock.method(client.board, 'reply', async () => await Promise.reject(new Error('offline')))
  assert.equal(await answerDecision(client, request.id, request.version, choice, 'Solo iniziali'), 'answered')
  outage.mock.restore()
  return pilot
}

test('a change of decider, deadline, instructions or assignment invalidates a decision, and only the resource owner can answer', async () => {
  const { studio, space, customer, path, client, reviewer, id, request } = await askedIn('Aurora')
  const lead = await humanActor(studio, path)
  const alternate = await addClient(db, space, 'elena')
  const decider = await humanActor(alternate, path)
  const latest = async () => await decisionOn(space, id)
  const replace = async ({ epoch, version }, changes) => {
    const { decision } = await reviewer.call('block_task', { id, epoch, replaces: version, ...QUESTION, ...changes })
    return decision
  }
  assert.equal(request.status, 'waiting')
  await assert.rejects(changeStatus(studio.userId, path, 'archived'), /incarichi aperti/u)
  await appointLead(studio.userId, path, alternate.userId)
  await assert.rejects(accept(client, request), { code: 'decision_stale' })
  const { status } = await latest()
  assert.equal(status, 'superseded')
  assert.partialDeepStrictEqual(await replace(request), { decider: 'elena' })
  const next = await latest()
  await expireDecision(db, next.id)
  await assert.rejects(accept(decider, next), { code: 'decision_stale' })
  assert.equal(await stateOf(id), 'blocked')
  assert.partialDeepStrictEqual(await replace(next, { resourceOwner: 'team' }), { side: 'team' })
  const internal = await latest()
  assert.equal(internal.handle, studio.handle)
  await assert.rejects(accept(decider, internal), /referente/u)
  const { revision } = await rootOf(id)
  await team.as(customer.handle).edit(id, 'Un obiettivo diverso', { revision })
  await assert.rejects(accept(lead, internal), { code: 'decision_stale' })
  assert.equal(await stateOf(id), 'blocked')
  await replace(internal, { resourceOwner: 'team', reason: 'Procediamo con il nuovo obiettivo?' })
  const { decision: proposed } = await reviewer.call('read_thread', { id })
  assert.equal(proposed.side, 'team')
  const current = await latest()
  assert.equal(current.version, 4)
  assert.equal(await accept(lead, current), 'resumed')
  const { task } = await rootOf(id)
  assert.equal(task.state, 'ready')
  const change = { note: 'Cambio del revisore', to: studio.handle, expected: reviewer.handle }
  const reassign = async (input) => {
    await handOver(client, await requestAt(client, { task: id, epoch: task.epoch }), input)
  }
  await reassign(change)
  await assert.rejects(reassign({ ...change, to: customer.handle }), { code: 'assignee_changed' })
  await refused(reviewer.call('claim_task', { id }), 'task_assigned')
  await claimTask(lead, await rootOf(id), 300)
  await completeTask(lead, await rootOf(id), 'Controllo manuale')
  assert.partialDeepStrictEqual(await rootOf(id), { task: { result: 'Controllo manuale' } })
  await changeStatus(studio.userId, path, 'archived')
})

test('an activity wait cannot return a message published after the connection was disabled', { timeout: 15_000 }, async (t) => {
  const { studio, space, customer, path } = await createPilot(db, 'Boreale', 'remo', 'elisa')
  const reader = await connectIn(db, space, customer, 'reader', ['board:read'])
  const start = await team.as(studio.handle).post(path, { text: 'Before', noSync: true })
  const waits = reached(t, team, reader.handle, (board) => board, 'wait')
  const waiting = reader.call('wait_for_activity', { channel: path, after: start.id, timeoutSeconds: 4 })
  await waits
  await setConnection(studio.userId, path, customer.userId, reader.clientId, false)
  await team.as(studio.handle).post(path, { text: 'New material', noSync: true })
  await refused(waiting, 'unauthorized')
  assert.doesNotMatch(JSON.stringify(await waiting), /New material/u)
})

test('a shared identity can reconnect after a revoked consent without moving between active connections', async () => {
  const { space, customer } = await createPilot(db, 'Luce', 'teresa', 'sara')
  const { userId } = customer
  const first = await connectIn(db, space, customer, 'writer')
  const clientId = 'new-writer'
  const current = { organizationId: space.id, member: customer, token: { userId, clientId } }
  await registerClient(db, clientId)
  assert.equal(await bindConnection(userId, clientId, { spaceId: space.id, purpose: 'Scrittura' }), true)
  await assert.rejects(upsertAgentIdentity(current, 'writer'), /another connection/u)
  await deleteIdentity(userId, first.handle)
  await assert.rejects(upsertAgentIdentity(current, 'writer'), /another connection/u)
  await revokeAgentAccess({ userId, clientId: first.clientId })
  const restored = await upsertAgentIdentity(current, 'writer')
  assert.equal(restored.profile, first.handle)
  await assert.rejects(upsertAgentIdentity(current, 'another'), /same agent name/u)
  await refused(first.call('whoami'), 'unauthorized')
})

test('two deliveries of a request for changes both report it', async (t) => {
  const { client, customer, path, request } = await answeredButNotDelivered(t, 'Mercurio', 'revise')
  const second = await humanActor(customer, path)
  const reply = second.board.reply.bind(second.board)
  t.mock.method(second.board, 'reply', async (...args) => {
    const sent = await reply(...args)
    assert.equal(await deliverDecision(client, request.id), 'revision')
    return sent
  })
  assert.equal(await deliverDecision(second, request.id), 'revision')
})

test('a delivery that finds the task moved on reports what another delivery recorded', async (t) => {
  const { client, customer, path, id, request } = await answeredButNotDelivered(t, 'Giove')
  const second = await humanActor(customer, path)
  const { live } = second.shared
  second.shared.live = async () => {
    second.shared.live = live
    assert.equal(await deliverDecision(client, request.id), 'resumed')
    const { revision } = await rootOf(id)
    await team.as(customer.handle).edit(id, 'Un altro obiettivo', { revision })
    return await live()
  }
  assert.equal(await deliverDecision(second, request.id), 'resumed')
})

const someoneWaitsForALock = async () => {
  const { rowCount } = await db.$client.query('SELECT 1 FROM pg_locks WHERE NOT granted')
  assert.notEqual(rowCount, 0)
}

test('a contact changed while the task is being unblocked changes only after the answer has been used', async (t) => {
  const changes = {
    Sostituito: async ({ studio, space, path }) => {
      const next = await addClient(db, space, 'altra')
      await appointLead(studio.userId, path, next.userId)
    },
    Rimosso: async ({ studio, customer, path }) => {
      await removeMember(studio.userId, path, customer.userId)
    },
    Sospeso: async ({ customer }) => {
      await suspend(db, customer.userId)
    },
    Fermo: async ({ studio, path }) => {
      await changeStatus(studio.userId, path, 'paused')
    },
  }
  await Array.fromAsync(Object.entries(changes), async ([name, change]) => {
    const pilot = await answeredButNotDelivered(t, name)
    const order = []
    const applyChange = async () => {
      await change(pilot)
      order.push('contact')
    }
    const changed = Promise.withResolvers()
    const resume = team.tasks.unblock.bind(team.tasks)
    const unblock = t.mock.method(team.tasks, 'unblock', async (...args) => {
      changed.resolve(applyChange())
      await Promise.race([changed.promise, t.waitFor(someoneWaitsForALock, { interval: 5, timeout: 30_000 })])
      const resumed = await resume(...args)
      order.push('task')
      return resumed
    })
    assert.equal(await deliverDecision(pilot.client, pilot.request.id), 'resumed', name)
    await changed.promise
    unblock.mock.restore()
    assert.deepEqual(order, ['task', 'contact'], name)
    assert.partialDeepStrictEqual(await decisionOn(pilot.space, pilot.id), { status: 'resumed' }, name)
  })
})

test('the team overview and shared space retain open work beyond the latest fifty conversations', async () => {
  const { space, studio, customer, path } = await createPilot(db, 'Carta', 'bianca', 'elena-carta')
  const client = await humanActor(customer, path)
  const owner = await humanActor(studio, path)
  const id = await assign(client, studio.handle, { clientId: 'checks-old', text: 'Prima richiesta', expected: 'Una proposta' })
  await Array.fromAsync({ length: 51 }, (_, i) => client.board.post(path, { text: `Domanda più recente ${i}`, noSync: true }))
  const feed = await activity(owner)
  assert.ok(feed.older)
  const ready = feed.items.filter(FEED_FILTERS.ready.shows)
  assert.deepEqual(pluck(ready, 'id'), [id])
  const open = await teamOverview(studio, [space])
  assert.ok(pluck(open.rows, 'id').includes(id))
  const search = await activity(owner, { search: 'recente' })
  assert.ok(!pluck(search.items, 'id').includes(id))
  await claimTask(owner, await rootOf(id), 300)
  await assert.rejects(changeStatus(studio.userId, path, 'archived'), /incarichi aperti/u)
  const { items } = await activity(owner)
  assert.equal(items.filter((row) => row.id === id && row.state === 'claimed').length, 1)
  await completeTask(owner, await rootOf(id), 'Una proposta per Carta')
  const delivered = await teamOverview(studio, [space])
  const deliveries = delivered.rows.filter((row) => row.id === id)
  assert.deepEqual(pluck(deliveries, 'last'), ['Una proposta per Carta'])
  await changeStatus(studio.userId, path, 'archived')
  const archived = await teamOverview(studio, [space])
  assert.deepEqual(archived.rows, [])
})
