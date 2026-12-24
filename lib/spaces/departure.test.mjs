import assert from 'node:assert/strict'
import { test } from 'node:test'

import { authorizedRpc, toolsFor } from '../testing/mcp.mjs'
import { connectIn, createPilot } from '../testing/spaces.mjs'
import { createMember, grantAccess, joinChannel, joinSpace, makePrivate, testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './identity.ts'

const { db, team } = await testWorkspace({ sharedBoard: true, channels: ['riservato', 'di-luca', 'interno'] })
const { removeMember, setCanConnect, setConnection, roster } = await import('./manage.ts')
const { membership } = await import('./access.ts')
const { channelAccess, INTERNAL_SCOPE } = await import('../channels/visibility.ts')
const { openChannel } = await import('../channels/manage.ts')

const manager = await createMember(db, 'admin', { manager: true })

const connected = async (token, ...names) => {
  const { mcpHandler } = await import('../mcp/server.ts')
  const rpc = await authorizedRpc(token, mcpHandler)
  return await Array.fromAsync(names, async (name) => {
    const call = toolsFor(rpc, name)
    await call('whoami')
    return call
  })
}

const task = async (id) => {
  const { message } = await team.thread(id)
  return message.task
}

const schedule = async (author, channel = 'generale') => {
  const { id } = await team.as(author).schedule(channel, { text: 'Promemoria', in: '1d' })
  return id
}

const pendingSchedules = async (ids) => {
  const schedules = await team.schedules({})
  const pending = new Set(schedules.map(({ id }) => id))
  return ids.map((id) => pending.has(id))
}

const readable = async (userId) => {
  const { allowed } = await channelAccess(db, userId, INTERNAL_SCOPE)
  return [...allowed].toSorted()
}

test('the manager removes a person from Interno, with their private channels, schedules and open tasks', async () => {
  const luca = await createMember(db, 'luca')
  const marta = await createMember(db, 'marta')
  await makePrivate(db, 'riservato', marta)
  await makePrivate(db, 'di-luca', luca)
  await Array.fromAsync(['riservato', 'di-luca'], async (path) => {
    await joinChannel(db, path, luca)
    await joinChannel(db, path, marta)
  })
  const { space: aurora } = await createPilot(db, 'Aurora', 'capo', 'anna')
  await joinSpace(db, luca, aurora.id, 'team')
  await openChannel(aurora, 'trattativa', { userId: luca, isPrivate: true })

  const [bot] = await connected(await grantAccess(db, luca, 'luca-client', INTERNAL), 'bot')
  const [colleague] = await connected(await grantAccess(db, marta, 'marta-client', INTERNAL), 'bot')
  const create = async (channel, text, args = {}) => {
    const { task: created } = await colleague('create_task', { channel, text, ...args })
    return created.id
  }
  const assigned = await create('riservato', 'Rileggi il contratto', { assignTo: 'luca' })
  const working = await create('generale', 'Prepara la demo', { assignTo: 'bot--luca' })
  const { claim } = await bot('claim_task', { id: working })
  const pooled = await create('generale', 'Riordina gli appunti')
  await bot('claim_task', { id: pooled })
  const stopped = await create('generale', 'Scegli il titolo', { assignTo: 'bot--luca' })
  const held = await bot('claim_task', { id: stopped })
  await bot('block_task', { id: stopped, epoch: held.claim.epoch, reason: 'Approvi il titolo?', kind: 'awaiting_approval' })
  const others = await create('generale', 'Aggiorna il listino', { assignTo: 'marta' })
  const { task: elsewhere } = await team.tasks.create(aurora.path, { text: 'Rivedi la bozza', for: 'local:user:workspace+luca' })

  const mine = [await schedule('luca', 'generale'), await schedule('bot--luca', 'riservato')]
  const kept = [await schedule('marta', 'generale'), await schedule('luca', aurora.path)]

  assert.deepEqual(await readable(luca), ['di-luca', 'generale', 'interno', 'riservato'])
  assert.equal(await removeMember(manager, INTERNAL, luca), true)

  assert.equal(await membership(db, luca, INTERNAL), null)
  assert.notEqual(await membership(db, luca, aurora.path), null)
  const { rows: accounts } = await db.$client.query('SELECT "suspendedAt" FROM "user" WHERE id = $1', [luca])
  assert.deepEqual(accounts, [{ suspendedAt: null }])
  assert.deepEqual(await readable(luca), [])
  const { channels: inAurora } = await channelAccess(db, luca, { organizationId: aurora.id })
  assert.deepEqual(
    inAurora.map(({ name }) => name),
    ['generale', 'trattativa']
  )
  assert.deepEqual(await readable(marta), ['di-luca', 'generale', 'interno', 'riservato'])
  const { error } = await bot('list_channels')
  assert.equal(error.code, 'unauthorized')

  assert.deepEqual(await pendingSchedules([...mine, ...kept]), [false, false, true, true])
  const released = await Promise.all([assigned, working, pooled, stopped].map(task))
  assert.deepEqual(
    released.map(({ state, for: assignee, claim: current }) => ({ state, assignee, claim: current })),
    ['ready', 'ready', 'ready', 'blocked'].map((state) => ({ state, assignee: null, claim: null }))
  )
  const untouched = await Promise.all([others, elsewhere.id].map(task))
  assert.deepEqual(
    untouched.map(({ for: assignee }) => assignee.split('+').at(-1)),
    ['marta', 'luca']
  )
  const taken = await colleague('claim_task', { id: working })
  assert.equal(taken.claimed, true)
  assert.ok(taken.claim.epoch > claim.epoch)

  await joinSpace(db, luca, INTERNAL, 'team')
  assert.deepEqual(await readable(luca), ['generale', 'interno'])
})

test('a colleague who leaves Interno keeps working in a client space and can move the same agent there', async () => {
  const { bindConnection, connectionChoice } = await import('../connections/consent.ts')
  const { readAccount } = await import('../accounts/membership.ts')
  const { spaceViewer } = await import('./viewer.ts')
  const { space, path } = await createPilot(db, 'Cobalto', 'rita', 'ivo')
  const dario = await createMember(db, 'dario')
  await joinSpace(db, dario, space.id, 'team')
  const viewer = async () => {
    const [seen, { member }] = await Promise.all([membership(db, dario, path), readAccount(dario)])
    return spaceViewer(seen, member, false)
  }
  await connected(await grantAccess(db, dario, 'dario-client', INTERNAL), 'bot')
  const before = await viewer()
  assert.deepEqual([before.side, before.canDiscuss], ['team', true])
  assert.equal(await bindConnection(dario, 'dario-client', { spaceId: space.id, purpose: 'Bozze' }), false)

  assert.equal(await removeMember(manager, INTERNAL, dario), true)

  const after = await viewer()
  assert.deepEqual([after.side, after.canDiscuss], ['team', false])
  const { existing, spaces } = await connectionChoice(dario, 'dario-client')
  assert.equal(existing, undefined)
  assert.deepEqual(
    spaces.map(({ id }) => id),
    [space.id]
  )
  assert.equal(await bindConnection(dario, 'dario-client', { spaceId: space.id, purpose: 'Bozze' }), true)
})

test('access ends even when Board cannot confirm the rest', async (t) => {
  const errors = t.mock.method(console, 'error', () => {})
  const nora = await createMember(db, 'nora')
  const reminder = await schedule('nora')
  const { task: assigned } = await team.tasks.create('generale', { text: 'Rispondi', for: 'local:user:workspace+nora' })
  t.mock.method(team, 'schedules', async () => await Promise.reject(new Error('Board unavailable')), { times: 1 })
  assert.equal(await removeMember(manager, INTERNAL, nora), false)
  assert.equal(errors.mock.callCount(), 1)
  assert.equal(await membership(db, nora, INTERNAL), null)
  assert.deepEqual(await pendingSchedules([reminder]), [true])
  const released = await task(assigned.id)
  assert.equal(released.for, null)
})

test('only the manager removes people from Interno, and never themselves', async () => {
  const pia = await createMember(db, 'pia')
  const remo = await createMember(db, 'remo')
  await assert.rejects(removeMember(pia, INTERNAL, remo), /Spazio non disponibile/u)
  await assert.rejects(removeMember(manager, INTERNAL, manager), /Spazio non disponibile/u)
  assert.notEqual(await membership(db, remo, INTERNAL), null)
})

test('Interno stays active and takes no request meant for a client space', async () => {
  const { changeStatus } = await import('./manage.ts')
  const { humanActor } = await import('./actor.ts')
  await Array.fromAsync(['paused', 'archived'], async (status) => {
    await assert.rejects(changeStatus(manager, INTERNAL, status), /Spazio non disponibile/u)
  })
  await assert.rejects(humanActor({ userId: manager, handle: 'admin' }, INTERNAL), /Spazio non disponibile/u)
  const { status } = await membership(db, manager, INTERNAL)
  assert.equal(status, 'active')
})

test('turning off agents in Interno stops their schedules, not those of the person', async () => {
  const olga = await createMember(db, 'olga')
  await connected(await grantAccess(db, olga, 'olga-one', INTERNAL), 'uno', 'due')
  await connected(await grantAccess(db, olga, 'olga-two', INTERNAL), 'tre')
  const ids = await Array.fromAsync(['uno--olga', 'due--olga', 'tre--olga', 'olga'], async (author) => await schedule(author))
  const space = await membership(db, manager, INTERNAL)
  const agents = async () => {
    const { connections } = await roster(space)
    return connections.filter(({ userId }) => userId === olga).map(({ name, enabled }) => ({ name, enabled }))
  }
  assert.deepEqual(await agents(), [
    { name: 'uno, due', enabled: true },
    { name: 'tre', enabled: true },
  ])
  assert.equal(await setConnection(manager, INTERNAL, olga, 'olga-one', false), true)
  assert.deepEqual(await pendingSchedules(ids), [false, false, true, true])
  assert.equal(await setCanConnect(manager, INTERNAL, olga, false), true)
  assert.deepEqual(await pendingSchedules(ids), [false, false, false, true])
  const revoked = await agents()
  assert.deepEqual(
    revoked.map(({ enabled }) => enabled),
    [false, false]
  )
})

test('a request stopped for a decision can be reassigned after its agent leaves the space', async () => {
  const { humanActor } = await import('./actor.ts')
  const { currentDecision } = await import('./decisions.ts')
  const { handOver, requestAt } = await import('./work.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Boreale', 'mario', 'alba')
  const teo = await createMember(db, 'teo')
  await joinSpace(db, teo, space.id, 'team')
  const token = await grantAccess(db, teo, 'teo-client', space.id)
  const [reviewer] = await connected(token, 'revisione')
  const { you } = await reviewer('whoami')
  const asks = await connectIn(db, space, customer, 'atlante')
  const { task: request } = await asks.call('create_task', {
    channel: 'generale',
    text: 'Controlla la bozza',
    assignTo: you.handle,
    expectedResult: 'Tre note',
    idempotencyKey: 'bozza',
  })
  const { claim } = await reviewer('claim_task', { id: request.id })
  const { decision } = await reviewer('block_task', {
    id: request.id,
    epoch: claim.epoch,
    reason: 'Includiamo le novità?',
    consequence: 'Le leggerà il team.',
  })
  assert.equal(decision.decider, 'alba')

  assert.equal(await removeMember(studio.userId, path, teo), true)
  const { status } = await currentDecision(space.id, request.id)
  assert.equal(status, 'superseded')
  const { state, for: assignee, epoch } = await task(request.id)
  assert.deepEqual({ state, assignee }, { state: 'ready', assignee: null })

  const actor = await humanActor(studio, path)
  await handOver(actor, await requestAt(actor, request.id, epoch), { to: 'mario', reason: 'Continuo io', expected: null })
  const reassigned = await task(request.id)
  assert.match(reassigned.for, /\+mario$/u)
})

test('a space with an open task in any channel, archived ones included, is not archived, and the error names the channels', async () => {
  const { archiveChannel } = await import('../channels/manage.ts')
  const { changeStatus } = await import('./manage.ts')
  const { studio, space, path } = await createPilot(db, 'Dalia', 'enea', 'flora')
  const by = { userId: studio.userId, isPrivate: true }
  const { channel: closed } = await openChannel(space, 'testi', by)
  const { channel: old } = await openChannel(space, 'vecchio', { ...by, isPrivate: false })
  const channels = [path, path, closed.path, old.path]
  const ids = await Array.fromAsync(channels, async (channel) => {
    const { task: created } = await team.as('flora').tasks.create(channel, { text: 'Da finire' })
    return created.id
  })
  await team.tasks.create('generale', { text: 'In un altro spazio' })
  await archiveChannel(studio.userId, space, 'vecchio')
  await assert.rejects(changeStatus(studio.userId, path, 'archived'), {
    message: 'Prima concludi o annulla i task aperti: #generale (2), #testi (1), #vecchio, archiviato (1).',
  })
  await Array.fromAsync(ids.slice(0, 3), async (id) => await team.as('flora').tasks.cancel(id, 'Non serve più'))
  await assert.rejects(changeStatus(studio.userId, path, 'archived'), {
    message: 'Prima concludi o annulla i task aperti: #vecchio, archiviato (1).',
  })
  await team.as('flora').tasks.cancel(ids[3], 'Non serve più')
  await changeStatus(studio.userId, path, 'archived')
  const { status } = await membership(db, studio.userId, path)
  assert.equal(status, 'archived')
})
