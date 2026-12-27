import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'

import { addClient, connectIn, createPilot } from '../testing/spaces.mjs'
import { expireDecision } from '../testing/time.mjs'
import { registerClient, reinstate, suspend, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })
const threadId = (url) => decodeURIComponent(new URL(url, 'http://localhost:3000').pathname.split('/').at(-1))

const taskOf = async (id) => {
  const { message } = await team.thread(id)
  return message.task
}

test('a change of decider, deadline, instructions or assignment invalidates a decision, and only the resource owner can answer', async () => {
  const { humanActor } = await import('./actor.ts')
  const { assignRequest, handOver, requestAt } = await import('./work.ts')
  const { claimTask, completeTask } = await import('../tasks/commands.ts')
  const { answerDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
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
      await reviewer.call('request_decision', {
        id,
        epoch: claim.epoch,
        side: 'client',
        question: 'Includere il nome?',
        consequence: 'Lo vedranno i partecipanti.',
        ...changes,
      })
    const latest = async () => {
      const [decision] = await decisionHistory(db, space.id, id)
      return decision
    }
    return { id, block, latest }
  }
  const { id, latest, block } = await work('change-lead')
  await assert.rejects(changeStatus(studio.userId, path, 'archived'), /task aperti: #generale \(1\)/u)
  await block()
  const original = await latest()
  assert.equal(original.status, 'waiting')
  await appointLead(studio.userId, path, alternate.userId)
  await assert.rejects(answerDecision(client, original.id, 1, 'accept', ''))
  const superseded = await latest()
  assert.equal(superseded.status, 'superseded')
  const fail = await block({ epoch: original.epoch, replaces: 1 })
  assert.equal(fail.decision?.decider, 'elena', JSON.stringify(fail))
  const next = await latest()
  const decider = await humanActor(alternate, path)
  await expireDecision(db, next.id)
  await assert.rejects(answerDecision(decider, next.id, next.version, 'accept', ''), { code: 'decision_stale' })
  const expired = await taskOf(id)
  assert.equal(expired.state, 'blocked')
  const ours = await block({ epoch: next.epoch, replaces: next.version, side: 'team' })
  assert.equal(ours.decision.side, 'team')
  const internal = await latest()
  assert.equal(internal.handle, studio.handle)
  await assert.rejects(answerDecision(decider, internal.id, internal.version, 'accept', ''), /referente/u)
  const { message: before } = await team.thread(id)
  await team.as(customer.handle).edit(id, 'Un obiettivo diverso', { revision: before.revision })
  await assert.rejects(answerDecision(lead, internal.id, internal.version, 'accept', ''), { code: 'decision_stale' })
  const edited = await taskOf(id)
  assert.equal(edited.state, 'blocked')
  await block({ epoch: internal.epoch, replaces: internal.version, side: 'team', question: 'Procediamo con il nuovo obiettivo?' })
  const { decision: proposed } = await reviewer.call('read_thread', { id })
  assert.equal(proposed.side, 'team')
  const current = await latest()
  assert.equal(current.version, 4)
  assert.equal(await answerDecision(lead, current.id, current.version, 'accept', ''), 'resumed')
  const { state, epoch } = await taskOf(id)
  assert.equal(state, 'ready')
  const change = { reason: 'Cambio del revisore', to: studio.handle, expected: reviewer.handle }
  const reassign = async (input) => {
    await handOver(client, await requestAt(client, id, epoch), input)
  }
  await reassign(change)
  await assert.rejects(reassign({ ...change, to: customer.handle }), { code: 'assignee_changed' })
  const { error } = await reviewer.call('claim_task', { id })
  assert.equal(error.code, 'task_assigned')
  const { message: reassigned } = await team.thread(id)
  await claimTask(lead, reassigned, 300)
  const { message: claimed } = await team.thread(id)
  await completeTask(lead, claimed, 'Controllo manuale')
  const completed = await taskOf(id)
  assert.equal(completed.result, 'Controllo manuale')
  await changeStatus(studio.userId, path, 'archived')
})

test('a side without a referente cannot be asked', async () => {
  const { humanActor } = await import('./actor.ts')
  const { assignRequest } = await import('./work.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { appointLead, removeMember } = await import('./manage.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Saturno', 'ivo', 'nadia')
  const successor = await addClient(db, space, 'olga')
  const reviewer = await connectIn(db, space, studio, 'bozze')
  const goal = { clientId: 'no-lead', text: 'Rileggi', expected: 'Due note', project: '', due: '', to: reviewer.handle, files: [] }
  const id = threadId(await assignRequest(await humanActor(customer, path), goal))
  const { claim } = await reviewer.call('claim_task', { id })
  const ask = async () =>
    await reviewer.call('request_decision', {
      id,
      epoch: claim.epoch,
      side: 'client',
      question: 'Includere il nome?',
      consequence: 'Lo vedranno i partecipanti.',
    })
  await removeMember(studio.userId, path, customer.userId)
  const { error } = await ask()
  assert.equal(error.code, 'decision_contact_missing')
  const { state } = await taskOf(id)
  assert.equal(state, 'claimed')
  assert.deepEqual(await decisionHistory(db, space.id, id), [])
  await appointLead(studio.userId, path, successor.userId)
  const { decision } = await ask()
  assert.equal(decision.decider, successor.handle)
})

test('an activity wait cannot return a message published after the connection was disabled', { timeout: 15_000 }, async (t) => {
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
      t.mock.method(instance, 'wait', async (...args) => {
        arrived.resolve()
        return await wait(...args)
      })
    }
    return instance
  })
  const waiting = reader.call('wait_for_activity', { channel: 'generale', after: start.id, timeoutSeconds: 4 })
  await arrived.promise
  await setConnection(studio.userId, path, customer.userId, reader.clientId, false)
  await team.as(studio.handle).post(path, { text: 'New material', noSync: true })
  const result = await waiting
  assert.equal(result.error?.code, 'unauthorized', JSON.stringify(result))
  assert.doesNotMatch(JSON.stringify(result), /New material/u)
})

test('a shared identity can reconnect after a revoked consent without moving between active connections', async () => {
  const { space, customer } = await createPilot(db, 'Luce', 'teresa', 'sara')
  const { bindConnection } = await import('../connections/consent.ts')
  const { upsertAgentIdentity, deleteIdentity } = await import('../mcp/identity.ts')
  const { revokeAgentAccess } = await import('../mcp/revocation.ts')
  const first = await connectIn(db, space, customer, 'writer')
  const current = {
    userId: customer.userId,
    userHandle: customer.handle,
    organizationId: space.id,
    agentName: 'writer',
    clientId: 'new-writer',
  }
  await registerClient(db, current.clientId)
  assert.equal(await bindConnection(customer.userId, current.clientId, { spaceId: space.id, purpose: 'Scrittura' }), true)
  await assert.rejects(upsertAgentIdentity(current), /another connection/u)
  await deleteIdentity(customer.userId, first.handle)
  await assert.rejects(upsertAgentIdentity(current), /another connection/u)
  await revokeAgentAccess({ userId: customer.userId, clientId: first.clientId })
  const restored = await upsertAgentIdentity(current)
  assert.equal(restored.profile, first.handle)
  await assert.rejects(upsertAgentIdentity({ ...current, agentName: 'another' }), /same agent name/u)
  const { error } = await first.call('whoami')
  assert.equal(error.code, 'unauthorized')
})

test('a human response can reconcile a lost Board acknowledgement without publishing twice', async (t) => {
  const { humanActor } = await import('./actor.ts')
  const { assignRequest } = await import('./work.ts')
  const { answerDecision, deliverDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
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
    })
  )
  const { claim } = await reviewer.call('claim_task', { id })
  await reviewer.call('request_decision', {
    id,
    epoch: claim.epoch,
    side: 'client',
    question: 'Includere il nome?',
    consequence: 'Lo vedranno i partecipanti.',
  })
  const [request] = await decisionHistory(db, space.id, id)
  const { tasks } = team
  const resume = tasks.unblock.bind(tasks)
  const interruption = t.mock.method(tasks, 'unblock', async (...args) => {
    await resume(...args)
    throw new Error('ack lost')
  })
  const state = await answerDecision(actor, request.id, request.version, 'limit', 'Solo iniziali')
  assert.equal(interruption.mock.calls.length, 1)
  interruption.mock.restore()
  assert.equal(state, 'answered')
  const task = await taskOf(id)
  assert.equal(task.state, 'ready')
  assert.equal(await deliverDecision(actor, request.id), 'resumed')
  const [delivered] = await decisionHistory(db, space.id, id)
  assert.equal(delivered.status, 'resumed')
  const { replies } = await team.thread(id)
  assert.equal(replies.filter((row) => row.text.includes('Solo iniziali')).length, 1)
})

test('two deliveries of one answer both record that the task resumed', async (t) => {
  const { humanActor } = await import('./actor.ts')
  const { assignRequest } = await import('./work.ts')
  const { answerDecision, deliverDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Marte', 'dario', 'livia')
  const [first, second] = [await humanActor(customer, path), await humanActor(customer, path)]
  const reviewer = await connectIn(db, space, studio, 'doppia')
  const goal = { clientId: 'twice', text: 'Rileggi', expected: 'Due note', project: '', due: '', to: reviewer.handle, files: [] }
  const id = threadId(await assignRequest(first, goal))
  const { claim } = await reviewer.call('claim_task', { id })
  await reviewer.call('request_decision', {
    id,
    epoch: claim.epoch,
    side: 'client',
    question: 'Includere il nome?',
    consequence: 'Lo vedranno i partecipanti.',
  })
  const [request] = await decisionHistory(db, space.id, id)
  const outage = t.mock.method(first.board, 'reply', async () => await Promise.reject(new Error('offline')))
  assert.equal(await answerDecision(first, request.id, request.version, 'accept', ''), 'answered')
  outage.mock.restore()

  const replied = Promise.withResolvers()
  const unblocked = Promise.withResolvers()
  const reply = second.board.reply.bind(second.board)
  t.mock.method(second.board, 'reply', async (...args) => {
    const sent = await reply(...args)
    replied.resolve()
    await unblocked.promise
    return sent
  })
  const overlapping = deliverDecision(second, request.id)
  await replied.promise
  const { tasks } = team
  const resume = tasks.unblock.bind(tasks)
  t.mock.method(tasks, 'unblock', async (...args) => {
    const resumed = await resume(...args)
    unblocked.resolve()
    return resumed
  })
  assert.equal(await deliverDecision(first, request.id), 'resumed')
  assert.equal(await overlapping, 'resumed')
  const [delivered] = await decisionHistory(db, space.id, id)
  assert.equal(delivered.status, 'resumed')
})

const answeredButNotDelivered = async (t, name, handles, choice = 'accept') => {
  const { humanActor } = await import('./actor.ts')
  const { assignRequest } = await import('./work.ts')
  const { answerDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { studio, space, customer, path } = await createPilot(db, name, ...handles)
  const actor = await humanActor(customer, path)
  const reviewer = await connectIn(db, space, studio, `agente-${name.toLowerCase()}`)
  const goal = { clientId: name, text: 'Rileggi', expected: 'Due note', project: '', due: '', to: reviewer.handle, files: [] }
  const id = threadId(await assignRequest(actor, goal))
  const { claim } = await reviewer.call('claim_task', { id })
  await reviewer.call('request_decision', {
    id,
    epoch: claim.epoch,
    side: 'client',
    question: 'Includere il nome?',
    consequence: 'Lo vedranno i partecipanti.',
  })
  const [request] = await decisionHistory(db, space.id, id)
  const outage = t.mock.method(actor.board, 'reply', async () => await Promise.reject(new Error('offline')))
  assert.equal(await answerDecision(actor, request.id, request.version, choice, 'Solo iniziali'), 'answered')
  outage.mock.restore()
  return { studio, space, customer, path, actor, id, request }
}

test('two deliveries of a request for changes both report it', async (t) => {
  const { humanActor } = await import('./actor.ts')
  const { deliverDecision } = await import('../tasks/decision-answer.ts')
  const { actor, customer, path, request } = await answeredButNotDelivered(t, 'Venere', ['capo-venere', 'cliente-venere'], 'revise')
  const second = await humanActor(customer, path)
  const reply = second.board.reply.bind(second.board)
  t.mock.method(second.board, 'reply', async (...args) => {
    const sent = await reply(...args)
    assert.equal(await deliverDecision(actor, request.id), 'revision')
    return sent
  })
  assert.equal(await deliverDecision(second, request.id), 'revision')
})

test('a delivery that finds the task moved on reports what another delivery recorded', async (t) => {
  const { humanActor } = await import('./actor.ts')
  const { deliverDecision } = await import('../tasks/decision-answer.ts')
  const { actor, customer, path, id, request } = await answeredButNotDelivered(t, 'Giove', ['capo-giove', 'cliente-giove'])
  const second = await humanActor(customer, path)
  const { live } = second
  second.live = async () => {
    second.live = live
    assert.equal(await deliverDecision(actor, request.id), 'resumed')
    const { message } = await team.thread(id)
    await team.as(customer.handle).edit(id, 'Un altro obiettivo', { revision: message.revision })
    return await live()
  }
  assert.equal(await deliverDecision(second, request.id), 'resumed')
})

test('an answer resumes nothing when its referente is suspended or its space paused before the unblock', async (t) => {
  const { deliverDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { changeStatus } = await import('./manage.ts')
  const stops = {
    Nettuno: async ({ customer }) => {
      await suspend(db, customer.userId)
      return async () => {
        await reinstate(db, customer.userId)
      }
    },
    Urano: async ({ studio, path }) => {
      await changeStatus(studio.userId, path, 'paused')
      return async () => await changeStatus(studio.userId, path, 'active')
    },
  }
  await Array.fromAsync(Object.entries(stops), async ([name, stop]) => {
    const suffix = name.toLowerCase()
    const pilot = await answeredButNotDelivered(t, name, [`capo-${suffix}`, `cliente-${suffix}`])
    const { actor, id, request, space } = pilot
    const { live } = actor
    const undo = Promise.withResolvers()
    const readings = []
    actor.live = async () => {
      const access = await live()
      readings.push(access)
      if (readings.length === 2) {
        undo.resolve(await stop(pilot))
      }
      return access
    }
    assert.equal(await deliverDecision(actor, request.id), 'answered', name)
    actor.live = live
    const { state } = await taskOf(id)
    assert.equal(state, 'blocked', name)
    const resume = await undo.promise
    await resume()
    assert.equal(await deliverDecision(actor, request.id), 'resumed', name)
    const [{ status }] = await decisionHistory(db, space.id, id)
    assert.equal(status, 'resumed', name)
  })
})

test('a referente replaced while they are being asked cannot answer', async (t) => {
  const { db: workspace } = await import('../db/index.ts')
  const { appointLead } = await import('./manage.ts')
  const { taskFor } = await import('../tasks/actor.ts')
  const { askForDecision, claimTask } = await import('../tasks/commands.ts')
  const { answerDecision } = await import('../tasks/decision-answer.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Cerere', 'elio', 'mina')
  const successor = await addClient(db, space, 'zeno')
  const { task } = await team.as(studio.handle).tasks.create(path, { text: 'Rileggi' })
  const ready = await taskFor(studio, task.id)
  const { epoch } = await claimTask(ready.actor, ready.root, 300)
  const { actor, root } = await taskFor(studio, task.id)
  const transaction = workspace.transaction.bind(workspace)
  const asking = t.mock.method(workspace, 'transaction', async (work) => {
    asking.mock.restore()
    await appointLead(studio.userId, path, successor.userId)
    return await transaction(work)
  })
  const proposal = { epoch, side: 'client', question: 'Includere il nome?', consequence: 'Lo vedranno i partecipanti.' }
  const { decision } = await askForDecision(actor, root, proposal)
  assert.equal(decision.handle, customer.handle)
  const { actor: replaced } = await taskFor(customer, task.id)
  await assert.rejects(answerDecision(replaced, decision.id, decision.version, 'accept', ''), { code: 'decision_stale' })
  const { state } = await taskOf(task.id)
  assert.equal(state, 'blocked')
})

test('an answer saved for one stop never resumes a later one', async (t) => {
  const { deliverDecision } = await import('../tasks/decision-answer.ts')
  const { actor, id, request } = await answeredButNotDelivered(t, 'Plutone', ['capo-plutone', 'cliente-plutone'])
  await team.tasks.unblock(id)
  const { for: assignee } = await taskOf(id)
  const claim = await team.as(assignee.split('+').at(-1)).tasks.claim(id)
  await claim.block('In attesa del referente.', { kind: 'awaiting_approval' })
  assert.equal(await deliverDecision(actor, request.id), 'superseded')
  const { state } = await taskOf(id)
  assert.equal(state, 'blocked')
})

const waitsForALock = async () => {
  const { rowCount } = await db.$client.query('SELECT 1 FROM pg_locks WHERE NOT granted')
  if (rowCount === 0) {
    await setTimeout(5)
    await waitsForALock()
  }
}

test('a contact changed while the task is being unblocked changes only after the answer has been used', async (t) => {
  const { deliverDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { appointLead, changeStatus, removeMember } = await import('./manage.ts')
  const changes = {
    Sostituito: async ({ studio, path, next }) => {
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
    const suffix = name.toLowerCase()
    const pilot = await answeredButNotDelivered(t, name, [`capo-${suffix}`, `cliente-${suffix}`])
    const next = await addClient(db, pilot.space, `altra-${suffix}`)
    const order = []
    const applyChange = async () => {
      await change({ ...pilot, next })
      order.push('contact')
    }
    const changed = Promise.withResolvers()
    const resume = team.tasks.unblock.bind(team.tasks)
    const unblock = t.mock.method(team.tasks, 'unblock', async (...args) => {
      changed.resolve(applyChange())
      await Promise.race([changed.promise, waitsForALock()])
      const resumed = await resume(...args)
      order.push('task')
      return resumed
    })
    assert.equal(await deliverDecision(pilot.actor, pilot.request.id), 'resumed', name)
    await changed.promise
    unblock.mock.restore()
    assert.deepEqual(order, ['task', 'contact'], name)
    const [delivered] = await decisionHistory(db, pilot.space.id, pilot.id)
    assert.equal(delivered.status, 'resumed', name)
  })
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
    })
  )
  const message = 'Domanda più recente'
  await Array.fromAsync({ length: 51 }, (_, i) => client.board.post(path, { text: `${message} ${i}`, noSync: true }))
  const feed = await activity(owner)
  assert.ok(feed.older)
  assert.deepEqual(
    feed.items.filter((row) => visibleIn(row, 'ready')).map((row) => row.id),
    [id]
  )
  const open = await teamOverview(studio, [space])
  assert.ok(open.rows.some((row) => row.id === id))
  const search = await activity(owner, { search: 'recente' })
  assert.equal(
    search.items.some((row) => row.id === id),
    false
  )
  const { message: ready } = await team.thread(id)
  await claimTask(owner, ready, 300)
  await assert.rejects(changeStatus(studio.userId, path, 'archived'), /task aperti: #generale \(1\)/u)
  const { items } = await activity(owner)
  assert.equal(items.filter((row) => row.id === id && row.state === 'claimed').length, 1)
  const { message: claimed } = await team.thread(id)
  await completeTask(owner, claimed, 'Una proposta per Carta')
  const delivered = await teamOverview(studio, [space])
  const deliveries = delivered.rows.filter((row) => row.id === id)
  assert.equal(deliveries.length, 1)
  assert.equal(deliveries[0].last, 'Una proposta per Carta')
  await changeStatus(studio.userId, path, 'archived')
  const archived = await teamOverview(studio, [space])
  assert.deepEqual(archived.rows, [])
})
