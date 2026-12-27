import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'

import { actorIn, addClient, assignNew, connectIn, createPilot } from '../testing/spaces.mjs'
import { expireDecision } from '../testing/time.mjs'
import { reinstate, suspend, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })

const taskOf = async (id) => {
  const { message } = await team.thread(id)
  return message.task
}

test('a change of decider, deadline, instructions or assignment invalidates a decision, and only the resource owner can answer', async () => {
  const { assignTask, claimTask, completeTask } = await import('../tasks/commands.ts')
  const { answerDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { appointLead, changeStatus } = await import('./manage.ts')
  const { studio, space, customer, path } = await createPilot(db)
  const client = await actorIn(customer, path)
  const lead = await actorIn(studio, path)
  const alternate = await addClient(db, space, 'elena')
  const reviewer = await connectIn(db, space, studio, 'correzione')
  const work = async () => {
    const id = await assignNew(client, reviewer.handle, 'Rivedi la sezione 1')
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
  const { id, latest, block } = await work()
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
  const decider = await actorIn(alternate, path)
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
  const { message: answered } = await team.thread(id)
  assert.equal(answered.task.state, 'ready')
  const reassign = async (to) => {
    const { message: root } = await team.thread(id)
    await assignTask(client, root, to, reviewer.handle)
  }
  await reassign(studio.handle)
  await assert.rejects(reassign(customer.handle), { code: 'assignee_changed' })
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
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { appointLead, removeMember } = await import('./manage.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Saturno', 'ivo', 'nadia')
  const successor = await addClient(db, space, 'olga')
  const reviewer = await connectIn(db, space, studio, 'bozze')
  const id = await assignNew(await actorIn(customer, path), reviewer.handle)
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

test('an agent name does not move between active connections, and is free again once deleted', async () => {
  const { space, customer } = await createPilot(db, 'Luce', 'teresa', 'sara')
  const { deleteIdentity } = await import('../mcp/identity.ts')
  const { revokeAgentAccess } = await import('../mcp/revocation.ts')
  const first = await connectIn(db, space, customer, 'writer')
  const second = await connectIn(db, space, customer, 'altra-app')
  const { error: taken } = await second.call('whoami', { as: 'writer' })
  assert.equal(taken.code, 'invalid_as')
  await deleteIdentity(customer.userId, first.handle)
  const { you } = await second.call('whoami', { as: 'writer' })
  assert.equal(you.handle, first.handle)
  const { error: moved } = await first.call('whoami')
  assert.equal(moved.code, 'invalid_as')
  await revokeAgentAccess({ userId: customer.userId, clientId: first.clientId })
  const { error: revoked } = await first.call('whoami')
  assert.equal(revoked.code, 'unauthorized')
})

test('a human response can reconcile a lost Board acknowledgement without publishing twice', async (t) => {
  const { answerDecision, deliverDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Venere', 'diego', 'lucia')
  const actor = await actorIn(customer, path)
  const reviewer = await connectIn(db, space, studio, 'note')
  const id = await assignNew(actor, reviewer.handle)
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
  const { answerDecision, deliverDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { studio, space, customer, path } = await createPilot(db, 'Marte', 'dario', 'livia')
  const [first, second] = [await actorIn(customer, path), await actorIn(customer, path)]
  const reviewer = await connectIn(db, space, studio, 'doppia')
  const id = await assignNew(first, reviewer.handle)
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
  const { answerDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { studio, space, customer, path } = await createPilot(db, name, ...handles)
  const actor = await actorIn(customer, path)
  const reviewer = await connectIn(db, space, studio, `agente-${name.toLowerCase()}`)
  const id = await assignNew(actor, reviewer.handle)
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
  const { deliverDecision } = await import('../tasks/decision-answer.ts')
  const { actor, customer, path, request } = await answeredButNotDelivered(t, 'Venere', ['capo-venere', 'cliente-venere'], 'revise')
  const second = await actorIn(customer, path)
  const reply = second.board.reply.bind(second.board)
  t.mock.method(second.board, 'reply', async (...args) => {
    const sent = await reply(...args)
    assert.equal(await deliverDecision(actor, request.id), 'revision')
    return sent
  })
  assert.equal(await deliverDecision(second, request.id), 'revision')
})

test('a delivery that finds the task moved on reports what another delivery recorded', async (t) => {
  const { deliverDecision } = await import('../tasks/decision-answer.ts')
  const { actor, customer, path, id, request } = await answeredButNotDelivered(t, 'Giove', ['capo-giove', 'cliente-giove'])
  const second = await actorIn(customer, path)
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

test('an open task older than the last fifty conversations still keeps its space from being archived', async () => {
  const { studio, customer, path } = await createPilot(db, 'Carta', 'bianca', 'elena-carta')
  const { changeStatus } = await import('./manage.ts')
  const { claimTask, completeTask } = await import('../tasks/commands.ts')
  const client = await actorIn(customer, path)
  const owner = await actorIn(studio, path)
  const id = await assignNew(client, studio.handle, 'Prima richiesta per Carta')
  await Array.fromAsync({ length: 51 }, async (_, i) => await client.board.post(path, { text: `Domanda più recente ${i}`, noSync: true }))
  const { message: ready } = await team.thread(id)
  await claimTask(owner, ready, 300)
  await assert.rejects(changeStatus(studio.userId, path, 'archived'), /task aperti: #generale \(1\)/u)
  const { message: claimed } = await team.thread(id)
  await completeTask(owner, claimed, 'Una proposta per Carta')
  await changeStatus(studio.userId, path, 'archived')
})
