import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { SYSTEM_HANDLE } from '../agents.ts'
import { handleOf } from '../board/actors.ts'
import { mentionsAsHandles } from '../board/mention-text.ts'
import { openDispatches } from '../dev-agent/records.ts'
import { actingAs } from '../testing/actions.mjs'
import { devTurns } from '../testing/dev-turns.mjs'
import { authorizedRpc, toolsFor } from '../testing/mcp.mjs'
import { everywhereIn } from '../testing/places.mjs'
import { addColleague, connectIn, createPilot } from '../testing/spaces.mjs'
import { createMember, grantAccess, INTERNO, joinChannel, joinSpace, makePrivate, testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './identity.ts'
import { levelsIn, setLevel } from './internal-agents.ts'

const { db, team } = await testWorkspace({ sharedBoard: true, channels: ['riservato', 'di-luca', 'interno'] })
const { removeMember, setCanConnect, setConnection, roster } = await import('./manage.ts')
const { membership } = await import('./access.ts')
const { channelAccess } = await import('../channels/visibility.ts')
const { openChannel } = await import('../channels/manage.ts')

const { settleInternalAgents } = await import('./departure.ts')
const { database } = await import('../../agent/lib/db.ts')
after(async () => {
  const agentDatabase = await database()
  await agentDatabase.$client.end()
})

const manager = await createMember(db, 'admin', { manager: true })
const administrator = { userId: manager, handle: 'admin', isAdmin: true }
const { callTool, giveTask, nextTurn } = await devTurns(db, administrator)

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
  const { allowed } = await channelAccess(db, userId, { organizationId: INTERNAL })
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
  await bot('block_task', { id: stopped, epoch: held.claim.epoch, question: 'Approvi il titolo?' })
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

const inInterno = () => {
  const boss = { userId: manager, handle: 'admin' }
  return { space: INTERNO, channel: 'generale', side: 'team', boss, referente: boss }
}

const inAClientSpace = async () => {
  const { studio, space, customer, path } = await createPilot(db, 'Ametista', 'vito', 'zoe')
  return { space, channel: path, side: 'client', boss: studio, referente: customer }
}

const everywhere = everywhereIn({ Interno: inInterno(), 'a client space': await inAClientSpace() })

everywhere(
  'whoever leaves gives back the tasks they had and withdraws the decisions they asked',
  async ({ space, channel, side, boss, referente }) => {
    const { taskFor } = await import('../tasks/actor.ts')
    const { assignTask } = await import('../tasks/commands.ts')
    const { answerDecision } = await import('../tasks/decision-answer.ts')
    const { currentDecision } = await import('../tasks/decisions.ts')
    const leaver = await addColleague(db, space, `parte-${side}`)
    const colleague = await addColleague(db, space, `resta-${side}`)
    const mine = await connectIn(db, space, leaver, 'revisione')
    const other = await connectIn(db, space, colleague, 'atlante')
    const { principal } = await team.me()
    const claimed = async (agent, author, assignee) => {
      const { task: created } = await team.as(author.handle).tasks.create(channel, {
        text: 'Prepara le note',
        noSync: true,
        ...(assignee && { for: `${principal}+${assignee}` }),
      })
      const { claim } = await agent.call('claim_task', { id: created.id })
      return { id: created.id, epoch: claim.epoch }
    }
    const asked = async (agent, assignee) => {
      const held = await claimed(agent, colleague, assignee)
      const proposal = { side, question: 'Includiamo le novità?', consequence: 'le leggono tutti.' }
      const { decision } = await agent.call('request_decision', { ...held, ...proposal })
      assert.equal(decision.decider, referente.handle)
      return held.id
    }
    const standing = async (id) => {
      const [{ message }, decision] = await Promise.all([team.thread(id), currentDecision(db, space.id, id)])
      const { state, for: assignee, blocked } = message.task
      return [state, assignee?.split('+').at(-1) ?? null, decision?.status ?? blocked?.kind]
    }

    const assigned = await asked(mine, mine.handle)
    const pooled = await asked(mine)
    const handedOver = await asked(mine, mine.handle)
    const { id: decision, version } = await currentDecision(db, space.id, handedOver)
    const answerer = await taskFor(referente, handedOver)
    assert.equal(await answerDecision(answerer.actor, decision, version, 'revise', 'Meno testo'), 'revision')
    const reassigning = await taskFor(boss, handedOver)
    await assignTask(reassigning.actor, reassigning.root, colleague.handle)
    const untouched = await asked(other, other.handle)
    const question = await claimed(other, leaver)
    const { notification } = await other.call('block_task', { ...question, question: 'Quale versione?' })
    assert.equal(notification.waitsFor, leaver.handle)

    assert.equal(await removeMember(boss.userId, space.path, leaver.userId), true)

    assert.deepEqual(await standing(assigned), ['ready', null, 'withdrawn'])
    assert.deepEqual(await standing(pooled), ['ready', null, 'withdrawn'])
    assert.deepEqual(await standing(handedOver), ['ready', colleague.handle, 'revision'])
    assert.deepEqual(await standing(untouched), ['blocked', other.handle, 'waiting'])
    assert.deepEqual(await standing(question.id), ['blocked', null, 'needs_input'])
    const { message, replies } = await team.thread(question.id)
    assert.equal(message.labels.attende, boss.handle)
    const notice = replies.at(-1)
    assert.deepEqual([handleOf(notice), mentionsAsHandles(notice.text)], [SYSTEM_HANDLE, `@${boss.handle} Quale versione?`])
    const { items } = await team.as(boss.handle).inbox.items({ unread: true })
    assert.deepEqual(items.find(({ thread }) => thread === question.id)?.reasons, ['mention'])
  }
)

test('a question passes to the manager even when the person it waited for is removed while the space is paused', async () => {
  const { taskFor } = await import('../tasks/actor.ts')
  const { askQuestion, claimTask } = await import('../tasks/commands.ts')
  const { changeStatus } = await import('./manage.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Opale', 'sandro', 'lidia')
  const colleague = await addColleague(db, space, 'pino')
  const { task: request } = await team.as(customer.handle).tasks.create(path, { text: 'Controlla la bozza', noSync: true })
  const ask = async (change, input) => {
    const { actor, root } = await taskFor(colleague, request.id)
    return await change(actor, root, input)
  }
  await ask(claimTask, 300)
  const { waitsFor } = await ask(askQuestion, { question: 'Quale versione?' })
  assert.equal(waitsFor, customer.handle)

  await changeStatus(studio.userId, path, 'paused')
  assert.equal(await removeMember(studio.userId, path, customer.userId), true)
  await changeStatus(studio.userId, path, 'active')
  const { message } = await team.thread(request.id)
  assert.equal(message.labels.attende, studio.handle)
})

test('a colleague who leaves Interno keeps working in a client space and can move the same agent there', async () => {
  const { bindConnection, connectionChoice } = await import('../connections/consent.ts')
  const { openSession } = await import('./session.ts')
  const { space, path } = await createPilot(db, 'Cobalto', 'rita', 'ivo')
  const dario = await createMember(db, 'dario')
  await joinSpace(db, dario, space.id, 'team')
  const placesOf = async () => {
    const sessions = await Promise.all([INTERNAL, path].map(async (slug) => await openSession({ userId: dario, handle: 'dario' }, slug)))
    return sessions.map((session) => session?.space.side ?? null)
  }
  await connected(await grantAccess(db, dario, 'dario-client', INTERNAL), 'bot')
  assert.deepEqual(await placesOf(), ['team', 'team'])
  assert.equal(await bindConnection(dario, 'dario-client', { spaceId: space.id, purpose: 'Bozze' }), false)

  assert.equal(await removeMember(manager, INTERNAL, dario), true)

  assert.deepEqual(await placesOf(), [null, 'team'])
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

test('Interno stays active', async () => {
  const { changeStatus } = await import('./manage.ts')
  await Array.fromAsync(['paused', 'archived'], async (status) => {
    await assert.rejects(changeStatus(manager, INTERNAL, status), /Spazio non disponibile/u)
  })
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

everywhere('moving an agent name to another connection cancels its schedules', async ({ space, channel, side }) => {
  const { revokeAgentAccess } = await import('../mcp/revocation.ts')
  const owner = await addColleague(db, space, `trasloca-${side}`)
  const first = await connectIn(db, space, owner, 'custode')
  const other = await connectIn(db, space, owner, 'nuovo')
  await revokeAgentAccess({ userId: owner.userId, clientId: first.clientId })
  const left = await schedule(first.handle, channel)
  const { you } = await other.call('whoami', { as: 'custode' })
  assert.equal(you.handle, first.handle)
  assert.deepEqual(await pendingSchedules([left]), [false])
})

test('a request stopped for a decision can be reassigned after its agent leaves the space', async () => {
  const { currentDecision } = await import('../tasks/decisions.ts')
  const { taskFor } = await import('../tasks/actor.ts')
  const { assignTask } = await import('../tasks/commands.ts')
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
  const { decision } = await reviewer('request_decision', {
    id: request.id,
    epoch: claim.epoch,
    side: 'client',
    question: 'Includiamo le novità?',
    consequence: 'Le leggerà il team.',
  })
  assert.equal(decision.decider, 'alba')

  assert.equal(await removeMember(studio.userId, path, teo), true)
  const { status } = await currentDecision(db, space.id, request.id)
  assert.equal(status, 'withdrawn')
  const { state, for: assignee } = await task(request.id)
  assert.deepEqual({ state, assignee }, { state: 'ready', assignee: null })

  const { actor, root } = await taskFor(studio, request.id)
  await assignTask(actor, root, 'mario', null)
  const reassigned = await task(request.id)
  assert.match(reassigned.for, /\+mario$/u)
})

test('a decision is withdrawn when the person who has its task leaves, whoever asked for it', async () => {
  const { currentDecision } = await import('../tasks/decisions.ts')
  const { askForDecision, assignTask, claimTask } = await import('../tasks/commands.ts')
  const { answerDecision } = await import('../tasks/decision-answer.ts')
  const { taskFor } = await import('../tasks/actor.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Corallo', 'fulvio', 'ines')
  const [asker, successor] = [await addColleague(db, space, 'dino'), await addColleague(db, space, 'lea')]
  const { task: request } = await team.as(customer.handle).tasks.create(path, { text: 'Controlla la bozza' })
  const { id } = request
  const run = async (who, change, ...input) => {
    const { actor, root } = await taskFor(who, id)
    return await change(actor, root, ...input)
  }
  const { epoch } = await run(asker, claimTask, 300)
  const proposal = { epoch, side: 'client', question: 'Includiamo le novità?', consequence: 'Le leggerà il team.' }
  const { decision } = await run(asker, askForDecision, proposal)
  const { actor } = await taskFor(customer, id)
  await answerDecision(actor, decision.id, decision.version, 'revise', 'Solo quelle stabili')
  await run(asker, assignTask, successor.handle)
  await run(asker, askForDecision, { ...proposal, question: 'E solo quelle stabili?', replaces: 1 })

  assert.equal(await removeMember(studio.userId, path, successor.userId), true)
  const { status, version } = await currentDecision(db, space.id, id)
  assert.deepEqual([version, status], [2, 'withdrawn'])
  const { state, for: assignee } = await task(id)
  assert.deepEqual([state, assignee], ['ready', null])
})

test('the decision of a removed referente closes even when Board cannot confirm the rest', async (t) => {
  const { currentDecision } = await import('../tasks/decisions.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Perla', 'ottavio', 'greta')
  const reviewer = await connectIn(db, space, studio, 'verifica')
  const { task: request } = await team.as(studio.handle).tasks.create(path, { text: 'Controlla la bozza' })
  const { id } = request
  const { claim } = await reviewer.call('claim_task', { id })
  const proposal = { side: 'client', question: 'Includiamo le novità?', consequence: 'Le leggerà il team.' }
  await reviewer.call('request_decision', { id, epoch: claim.epoch, ...proposal })
  t.mock.method(console, 'error', () => {})
  const outage = t.mock.method(team.tasks, 'list', async () => await Promise.reject(new Error('Board unavailable')))
  assert.equal(await removeMember(studio.userId, path, customer.userId), false)
  outage.mock.restore()
  const { status } = await currentDecision(db, space.id, id)
  assert.equal(status, 'superseded')
  const { state } = await task(id)
  assert.equal(state, 'blocked')
})

test('pausing a space cancels the scheduled messages of all its channels, and reopening does not bring them back', async () => {
  const { archiveChannel } = await import('../channels/manage.ts')
  const { changeStatus } = await import('./manage.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Giacinto', 'bice', 'nando')
  const other = await createPilot(db, 'Iris', 'delia', 'ugo')
  const by = { userId: studio.userId, isPrivate: true }
  const { channel: closed } = await openChannel(space, 'riservato', by)
  const { channel: old } = await openChannel(space, 'vecchio', { ...by, isPrivate: false })
  await archiveChannel(studio.userId, space, 'vecchio')
  const mine = [await schedule(customer.handle, path), await schedule(studio.handle, closed.path), await schedule(studio.handle, old.path)]
  const kept = [await schedule(other.customer.handle, other.path), await schedule('admin', 'generale')]

  assert.deepEqual(await changeStatus(studio.userId, path, 'paused'), { opened: false, silenced: true })
  assert.deepEqual(await pendingSchedules([...mine, ...kept]), [false, false, false, true, true])
  assert.deepEqual(await changeStatus(studio.userId, path, 'active'), { opened: false, silenced: true })
  assert.deepEqual(await pendingSchedules([...mine, ...kept]), [false, false, false, true, true])

  const later = await schedule(customer.handle, path)
  await changeStatus(studio.userId, path, 'archived')
  assert.deepEqual(await pendingSchedules([later, ...kept]), [false, true, true])
})

test('the space stays paused when Board does not confirm that its scheduled messages are canceled', async (t) => {
  const { changeStatus } = await import('./manage.ts')
  const { studio, customer, path } = await createPilot(db, 'Lilla', 'gino', 'mara')
  const reminder = await schedule(customer.handle, path)
  t.mock.method(console, 'error', () => {})
  t.mock.method(team, 'schedules', async () => await Promise.reject(new Error('Board unavailable')), { times: 1 })
  assert.deepEqual(await changeStatus(studio.userId, path, 'paused'), { opened: false, silenced: false })
  const { status } = await membership(db, studio.userId, path)
  assert.equal(status, 'paused')
  assert.deepEqual(await pendingSchedules([reminder]), [true])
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

const devSpace = async (name, owner, client) => {
  const pilot = await createPilot(db, name, owner, client)
  await joinSpace(db, manager, pilot.space.id, 'team')
  await setLevel(db, pilot.space.id, 'dev', 'team')
  return pilot
}

const standing = async (id) => {
  const { state, for: assignee } = await task(id)
  return [state, assignee?.split('+').at(-1) ?? null]
}

const changeAs = async (person, id, change, ...input) => {
  const { taskFor } = await import('../tasks/actor.ts')
  const commands = await import('../tasks/commands.ts')
  const { actor, root } = await taskFor(person, id)
  return await commands[change](actor, root, ...input)
}

const waitingTask = async (channel, text, giver) => {
  const { task: created } = await team.as(giver.handle).tasks.create(channel, { text, noSync: true })
  await changeAs(giver, created.id, 'assignTask', 'dev')
  return created.id
}

const isWaitingForDev = async (id) => {
  const { rows } = await db.$client.query('SELECT status FROM dev_agent_dispatch WHERE "threadId" = $1', [id])
  return rows.some(({ status }) => status === 'pending')
}

test('lowering the level takes back from Dev the tasks of whoever is excluded, and only those', async () => {
  const { studio, space, path } = await devSpace('Topazio', 'tullia', 'ettore')
  const nora = await addColleague(db, space, 'norma')
  const working = await giveTask(path, 'Aggiorna il listino', nora)
  const kept = await giveTask(path, 'Aggiorna i testi')
  const retried = await giveTask(path, 'Aggiorna le date', nora)
  assert.deepEqual(await callTool('task_fail', { reason: 'Manca il calendario' }, retried.turn), { ok: true })
  const queued = await waitingTask(path, 'Aggiorna le foto', studio)
  await changeAs(administrator, retried.id, 'retryTask')
  const { task: colleague } = await team.tasks.create(path, { text: 'Rileggi', for: 'local:user:workspace+norma' })

  await setLevel(db, space.id, 'dev', 'administrator')
  assert.equal(await settleInternalAgents(space), true)

  assert.deepEqual(await standing(working.id), ['ready', null])
  assert.deepEqual(await standing(queued), ['ready', null])
  assert.deepEqual(await standing(kept.id), ['claimed', 'dev'])
  assert.deepEqual(await standing(retried.id), ['ready', 'dev'])
  assert.deepEqual(await standing(colleague.id), ['ready', 'norma'])
  assert.deepEqual(await Promise.all([queued, retried.id].map(isWaitingForDev)), [false, true])
  const late = await callTool('task_complete', { result: 'Listino aggiornato' }, working.turn)
  assert.equal(late.ok, false)
  assert.deepEqual(await callTool('task_complete', { result: 'Testi aggiornati' }, kept.turn), { ok: true })
  const { thread } = await nextTurn()
  assert.equal(thread, retried.id)
})

test('disabling Dev empties its queue, stops its schedules in that space and leaves the other spaces alone', async () => {
  const { space, path } = await devSpace('Turchese', 'ulisse', 'vanda')
  const elsewhere = await devSpace('Granato', 'wanda', 'zeno')
  const working = await giveTask(path, 'Aggiorna il listino')
  const other = await giveTask(elsewhere.path, 'Aggiorna il listino')
  const queued = await waitingTask(path, 'Aggiorna i testi', administrator)
  const ids = [await schedule('dev', path), await schedule('admin', path), await schedule('dev', elsewhere.path)]

  await setLevel(db, space.id, 'dev', 'disabled')
  assert.equal(await settleInternalAgents(space), true)

  assert.deepEqual(await standing(working.id), ['ready', null])
  assert.deepEqual(await standing(queued), ['ready', null])
  assert.deepEqual(await openDispatches(db, { limit: 1 }), [])
  assert.deepEqual(await pendingSchedules(ids), [false, true, true])
  assert.deepEqual(await standing(other.id), ['claimed', 'dev'])
})

test('removing a person takes back what they had asked last, even while the space is paused, and nothing else', async () => {
  const { changeStatus } = await import('./manage.ts')
  const { studio, space, path } = await devSpace('Ambra', 'yuri', 'zita')
  const nora = await addColleague(db, space, 'nadia')
  const remo = await addColleague(db, space, 'renzo')
  const hers = await giveTask(path, 'Aggiorna il listino', nora)
  const his = await giveTask(path, 'Aggiorna i testi', remo)
  const reminder = await schedule('dev', path)

  assert.equal(await removeMember(studio.userId, path, nora.userId), true)
  assert.deepEqual(await standing(hers.id), ['ready', null])
  assert.deepEqual(await standing(his.id), ['claimed', 'dev'])
  assert.deepEqual(await pendingSchedules([reminder]), [true])

  await changeStatus(studio.userId, path, 'paused')
  const kept = await task(his.id)
  assert.equal(kept.state, 'claimed')
  assert.equal(await removeMember(studio.userId, path, remo.userId), true)
  assert.deepEqual(await standing(his.id), ['ready', null])
})

test('the level of a paused space takes back only the tasks of whoever it excludes', async () => {
  const { changeStatus } = await import('./manage.ts')
  const { studio, space, path } = await devSpace('Avorio', 'xenia', 'walter')
  const nora = await addColleague(db, space, 'natalia')
  const hers = await giveTask(path, 'Aggiorna il listino', nora)
  const mine = await giveTask(path, 'Aggiorna i testi')
  await changeStatus(studio.userId, path, 'paused')
  await setLevel(db, space.id, 'dev', 'administrator')
  assert.equal(await settleInternalAgents(space), true)
  assert.deepEqual(await standing(hers.id), ['ready', null])
  assert.deepEqual(await standing(mine.id), ['claimed', 'dev'])
})

test('a decision that Dev was waiting for is withdrawn with its task', async () => {
  const { currentDecision } = await import('../tasks/decisions.ts')
  const { space, path } = await devSpace('Quarzo', 'quinta', 'rocco')
  const nora = await addColleague(db, space, 'nives')
  const { id, turn } = await giveTask(path, 'Pubblica il listino', nora)
  const proposal = { side: 'client', question: 'Pubblico il listino?', consequence: 'lo leggono tutti.' }
  assert.deepEqual(await callTool('task_request_decision', proposal, turn), { ok: true, version: 1, waitsFor: 'rocco' })
  assert.deepEqual(await standing(id), ['blocked', 'dev'])

  await setLevel(db, space.id, 'dev', 'administrator')
  assert.equal(await settleInternalAgents(space), true)
  const { status } = await currentDecision(db, space.id, id)
  assert.equal(status, 'withdrawn')
  assert.deepEqual(await standing(id), ['ready', null])
})

test('a question that Dev had asked passes to the manager when whoever gave the work can neither restart it nor unblock it', async () => {
  const { studio, space, path } = await devSpace('Opale', 'oriana', 'saverio')
  const nora = await addColleague(db, space, 'nilde')
  const remo = await addColleague(db, space, 'rino')
  const stopped = async (creator, giver) => {
    const { task: created } = await team.as(creator.handle).tasks.create(path, { text: 'Aggiorna il listino', noSync: true })
    await changeAs(giver, created.id, 'assignTask', 'dev')
    assert.deepEqual(await callTool('task_block', { question: 'Con quali prezzi?' }, await nextTurn()), { ok: true })
    return created.id
  }
  const ids = [await stopped(nora, remo), await stopped(remo, remo), await stopped(nora, studio)]

  await setLevel(db, space.id, 'dev', 'administrator')
  assert.equal(await settleInternalAgents(space), true)

  const waiting = await Array.fromAsync(ids, async (id) => {
    const { message, replies } = await team.thread(id)
    return [message.task.state, message.task.for, message.labels.attende, replies.length]
  })
  assert.deepEqual(waiting, [
    ['blocked', null, studio.handle, 2],
    ['blocked', null, remo.handle, 1],
    ['blocked', null, studio.handle, 1],
  ])
  const { items } = await team.as(studio.handle).inbox.items({ unread: true })
  assert.ok(items.find(({ thread }) => thread === ids[0]).reasons.includes('mention'))
  await changeAs(studio, ids[0], 'unblockTask')
  await changeAs(remo, ids[1], 'unblockTask')
  assert.deepEqual(await standing(ids[0]), ['ready', null])
})

test('a turn that ends while its task is taken back leaves the space settled', async (t) => {
  const { space, path } = await devSpace('Onice', 'olimpia', 'pavel')
  const nora = await addColleague(db, space, 'nicla')
  const { id, turn } = await giveTask(path, 'Aggiorna il listino', nora)
  const list = team.tasks.list.bind(team.tasks)
  t.mock.method(
    team.tasks,
    'list',
    async (query) => {
      const page = await list(query)
      assert.deepEqual(await callTool('task_complete', { result: 'Fatto' }, turn), { ok: true })
      return page
    },
    { times: 1 }
  )
  await setLevel(db, space.id, 'dev', 'administrator')
  assert.equal(await settleInternalAgents(space), true)
  const { state } = await task(id)
  assert.equal(state, 'completed')
})

test('only the administrator sets who can give work to Dev, and lowering the level takes the work back', async (t) => {
  const { setAgentLevel } = await import('./actions.ts')
  const { studio, space, path } = await createPilot(db, 'Agata', 'livio', 'matilde')
  const set = async (userId, target, level) => {
    const form = new FormData()
    form.set('level', level)
    return await actingAs(t, userId, async () => await setAgentLevel({ agent: 'dev', ...target }, form))
  }
  const levelIn = async (id) => {
    const levels = await levelsIn(db, id)
    return levels.get('dev')
  }
  assert.deepEqual(await set(studio.userId, { space: path }, 'team'), {
    ok: false,
    error: 'Operazione riservata all’amministratore.',
  })
  assert.equal(await levelIn(space.id), 'disabled')
  assert.deepEqual(await set(manager, { space: path }, 'team'), { ok: false, error: 'Spazio non disponibile.' })
  assert.deepEqual(await set(manager, { space: INTERNAL }, 'chiunque'), { ok: false, error: 'Richiesta non valida.' })
  assert.deepEqual(await set(manager, { space: INTERNAL, agent: 'altro' }, 'team'), { ok: false, error: 'Richiesta non valida.' })

  assert.deepEqual(await set(manager, { space: INTERNAL }, 'team'), { ok: true, notice: 'Livello aggiornato.' })
  assert.equal(await levelIn(INTERNAL), 'team')
  const nora = await addColleague(db, INTERNO, 'noemi')
  const { id } = await giveTask('generale', 'Aggiorna il listino', nora)
  assert.deepEqual(await set(manager, { space: INTERNAL }, 'administrator'), { ok: true, notice: 'Livello aggiornato.' })
  assert.deepEqual(await standing(id), ['ready', null])

  t.mock.method(console, 'error', () => {})
  t.mock.method(team.tasks, 'list', async () => await Promise.reject(new Error('Board unavailable')), { times: 1 })
  assert.deepEqual(await set(manager, { space: INTERNAL }, 'disabled'), {
    ok: true,
    warning: 'Livello aggiornato. Controlla i task aperti di Dev: qualcuno potrebbe risultare ancora assegnato.',
  })
  assert.equal(await levelIn(INTERNAL), 'disabled')
})
