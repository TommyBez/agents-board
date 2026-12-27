import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoardError } from '@vercel/board'

import { actingAs } from '../testing/actions.mjs'
import { bothPlaces, everywhereIn } from '../testing/places.mjs'
import { connectIn } from '../testing/spaces.mjs'
import { channelPathOf, INTERNO, joinChannel, sessionOf, testWorkspace } from '../testing/workspace.mjs'
import { DEFAULT_FIELDS } from './labels.ts'

const { db, team } = await testWorkspace({ sharedBoard: true, channels: ['prodotto'] })
const { archiveChannel, openChannel, restoreChannel } = await import('../channels/manage.ts')
const { membership } = await import('../spaces/access.ts')
const { taskFor } = await import('./actor.ts')
const {
  askForDecision,
  askQuestion,
  assignTask,
  cancelTask,
  claimTask,
  completeNow,
  reopenTask,
  setFields,
  setNeeds,
  unblockTask,
  withdrawRequest,
} = await import('./commands.ts')
const { answerDecision } = await import('./decision-answer.ts')
const { decisionHistory } = await import('./decisions.ts')

const TEXT = 'Prepara le note\n\nRisultato atteso · Tre punti'
const QUESTION = 'Possiamo includere le novità beta?'
const CONSEQUENCE = 'le note citano la funzione.'
const URGENT = { ...DEFAULT_FIELDS, priority: 'urgent' }

const PLACES = await bothPlaces(db, 'prodotto')
const everywhere = everywhereIn(PLACES)

const rootOf = async (id) => {
  const { message } = await team.thread(id)
  return message
}

const run = async (who, id, change, ...input) => {
  const { actor, root } = await taskFor(who, id)
  return await change(actor, root, ...input)
}

const runAs = async (agent, who, id, change, ...input) => {
  const { actor, root } = await taskFor(who, id)
  return await change({ ...actor, profile: agent.handle, board: team.as(agent.handle) }, root, ...input)
}

const codeOf = async (attempt) => {
  try {
    const outcome = await attempt
    return outcome?.error?.code ?? 'accepted'
  } catch (error) {
    return error.code
  }
}

const claimed = async ({ atlas, channel, requester }, who = requester) => {
  const { task } = await team.as(atlas.handle).tasks.create(channel, { text: TEXT, noSync: true })
  await run(who, task.id, claimTask, 300)
  return task.id
}

const proposal = async ({ side }, id, changes) => {
  const { task } = await rootOf(id)
  return { epoch: task.epoch, question: QUESTION, consequence: CONSEQUENCE, side, ...changes }
}

const ask = async (place, id, changes) => await run(place.requester, id, askForDecision, await proposal(place, id, changes))

const waiting = async (place) => {
  const id = await claimed(place)
  await ask(place, id)
  return id
}

const waitingForAnAgent = async (place) => {
  const { atlas, channel, requester, reviewer } = place
  const { task } = await team.as(atlas.handle).tasks.create(channel, { text: TEXT, noSync: true })
  await runAs(reviewer, requester, task.id, claimTask, 300)
  await runAs(reviewer, requester, task.id, askForDecision, await proposal(place, task.id))
  return task.id
}

const answer = async ({ referente, space }, id, choice, detail = '') => {
  const [{ id: decision, version }] = await decisionHistory(db, space.id, id)
  const { actor } = await taskFor(referente, id)
  return await answerDecision(actor, decision, version, choice, detail)
}

const statuses = async ({ space }, id) => {
  const history = await decisionHistory(db, space.id, id)
  return history.map(({ status }) => status)
}

const held = async (id) => {
  const { text, task } = await rootOf(id)
  const { state, epoch, blocked, needs } = task
  return { text, state, epoch, blocked, needs, for: task.for }
}

const withdraw = async (who, id) => {
  const { task } = await rootOf(id)
  return await run(who, id, withdrawRequest, task.epoch)
}

everywhere('nothing but the referente’s answer or a withdrawal resumes a task waiting for a decision', async (place) => {
  const { atlas, channel, creator, manager, referente, requester, space } = place
  const { task: other } = await team.as(creator.handle).tasks.create(channel, { text: 'Un altro task', noSync: true })
  const id = await waiting(place)
  const stopped = await held(id)
  assert.equal(stopped.state, 'blocked')
  const { epoch } = stopped
  const { newestReply: after } = await atlas.call('read_thread', { id })
  const reply = { answer: 'Sì', after, idempotencyKey: `risposta-${id}` }
  const inPerson = { id: `sblocca-${id}`, text: 'Sì', after }
  const closed = space === INTERNO ? null : 'forbidden'

  const attempts = [
    ['decision_pending', async () => await run(creator, id, unblockTask)],
    ['decision_pending', async () => await run(manager, id, unblockTask)],
    ['decision_pending', async () => await run(referente, id, unblockTask, { epoch })],
    ['decision_pending', async () => await run(referente, id, unblockTask, { epoch, answer: inPerson })],
    ['decision_pending', async () => await atlas.call('unblock_task', { id, epoch })],
    ['decision_pending', async () => await atlas.call('unblock_task', { id, epoch, ...reply })],
    ['proposal_frozen', async () => await run(requester, id, assignTask, manager.handle)],
    ['proposal_frozen', async () => await atlas.call('assign_task', { id, assignTo: manager.handle })],
    ['proposal_frozen', async () => await run(manager, id, setNeeds, [other.id])],
    ['proposal_frozen', async () => await atlas.call('set_task_needs', { id, needs: [other.id] })],
    ['proposal_frozen', async () => await run(creator, id, setFields, URGENT, DEFAULT_FIELDS)],
    [closed ?? 'proposal_frozen', async () => await atlas.call('label_message', { id, set: { project: 'Lancio' } })],
    [closed ?? 'proposal_frozen', async () => await atlas.call('edit_message', { id, text: 'Prepara tutt’altro' })],
    [closed ?? 'reserved_label', async () => await atlas.call('label_message', { id, unset: ['risultato'] })],
    ['task_blocked', async () => await run(requester, id, claimTask, 300)],
    ['task_blocked', async () => await run(requester, id, completeNow, 'Fatto', epoch)],
    ['task_not_failed', async () => await run(creator, id, reopenTask)],
    ['accepted', async () => await team.as(referente.handle).reply(id, { text: 'Sì, procedi', noSync: true })],
    ['accepted', async () => await team.as(creator.handle).label(id, { set: { esito: 'approvato' } })],
  ]
  await Array.fromAsync(attempts, async ([expected, attempt], index) => {
    assert.equal(await codeOf(attempt()), expected, `attempt ${index}`)
    assert.deepEqual(await held(id), stopped, `attempt ${index}`)
  })
  assert.deepEqual(await statuses(place, id), ['waiting'])

  assert.equal(await answer(place, id, 'accept'), 'resumed')
  assert.deepEqual(await held(id), { ...stopped, state: 'ready', blocked: null })

  const second = await waiting(place)
  await withdraw(requester, second)
  const { task } = await rootOf(second)
  assert.equal(task.state, 'ready')
})

everywhere('the person who asked and the manager withdraw a decision, nobody else', async (place) => {
  const { creator, manager, referente, requester, stranger } = place
  const others = [creator, stranger, referente].filter(({ handle }) => handle !== manager.handle)
  await Array.fromAsync(
    [
      [requester, waiting],
      [requester, waitingForAnAgent],
      [manager, waiting],
    ],
    async ([who, stop]) => {
      const id = await stop(place)
      await Array.fromAsync(others, async (other) => {
        await assert.rejects(withdraw(other, id), { code: 'task_not_owned' }, other.handle)
      })
      const { epoch } = await held(id)
      await assert.rejects(run(who, id, withdrawRequest, epoch - 1), { code: 'decision_stale' })
      assert.deepEqual(await statuses(place, id), ['waiting'])
      await withdraw(who, id)
      assert.deepEqual(await statuses(place, id), ['withdrawn'])
      const { state } = await held(id)
      assert.equal(state, 'ready')
      await assert.rejects(withdraw(who, id), { code: 'not_blocked' })
    }
  )
})

everywhere('an agent asks, revises and withdraws a decision with one tool, and everyone reads whom it waits for', async (place) => {
  const { atlas, channel, creator, manager, referente, reviewer, side, space } = place
  const { task } = await team.as(creator.handle).tasks.create(channel, { text: TEXT, noSync: true })
  const { id } = task
  const {
    claim: { epoch },
  } = await reviewer.call('claim_task', { id })
  const request = async (args, { call } = reviewer) => await call('request_decision', { id, epoch, ...args })
  const incomplete = await request({ side, question: QUESTION })
  assert.equal(incomplete.error.message, 'Pass side, question and consequence, or withdraw=true.')
  const { decision, ...asked } = await request({ side, question: QUESTION, consequence: CONSEQUENCE })
  assert.deepEqual([decision.version, decision.decider, decision.notificationConfirmed], [1, referente.handle, undefined])
  assert.deepEqual([asked.task.task.stop, asked.task.task.waitsFor], ['decision', referente.handle])
  assert.ok(asked.task.availableActions.includes('request_decision'))
  const read = await atlas.call('read_thread', { id })
  assert.deepEqual([read.decision.question, read.decision.requiresHuman], [QUESTION, true])
  assert.equal(read.root.expectedResult, 'Tre punti')
  assert.ok(!read.root.availableActions.includes('unblock_task'))
  const { tasks } = await atlas.call('list_tasks', { compact: true, state: 'blocked' })
  const { stop, waitsFor } = tasks.find((row) => row.id === id)
  assert.deepEqual({ stop, waitsFor }, { stop: 'decision', waitsFor: referente.handle })
  await answer(place, id, 'revise', 'Solo quelle stabili')
  const next = await request({ side, question: 'E solo quelle stabili?', consequence: CONSEQUENCE, replaces: 1 })
  assert.equal(next.decision.version, 2)
  const refused = await request({ withdraw: true }, atlas)
  assert.equal(refused.error.code, 'task_not_owned')
  const secretary = await connectIn(db, space, manager, 'segreteria')
  const withdrawn = await request({ withdraw: true }, secretary)
  assert.equal(withdrawn.task.task.state, 'ready')
  assert.equal(withdrawn.decision, undefined)
  assert.deepEqual(await statuses(place, id), ['withdrawn', 'revision'])
})

everywhere('an answer is taken only from the referente in person, for the version they read', async (place) => {
  const { referente, space, stranger } = place
  const id = await waiting(place)
  const stopped = await held(id)
  const [{ id: decision, version }] = await decisionHistory(db, space.id, id)
  const { actor } = await taskFor(referente, id)
  const { actor: other } = await taskFor(stranger, id)
  const agent = await connectIn(db, space, referente, 'portavoce')
  const asAgent = { ...actor, profile: agent.handle, board: team.as(agent.handle) }
  const wrongPerson = { message: 'Può rispondere solo il referente indicato, con il proprio account.' }
  await assert.rejects(answerDecision(asAgent, decision, version, 'accept', ''), wrongPerson)
  await assert.rejects(answerDecision(other, decision, version, 'accept', ''), wrongPerson)
  await assert.rejects(answerDecision(actor, decision, version + 1, 'accept', ''), { code: 'decision_stale' })
  assert.deepEqual([await held(id), await statuses(place, id)], [stopped, ['waiting']])
})

everywhere('a proposal changed on Board by another client is never confirmed, whatever changed', async (place) => {
  const { atlas, channel, creator, manager } = place
  const { task: other } = await team.as(creator.handle).tasks.create(channel, { text: 'Un altro task', noSync: true })
  const author = team.as(atlas.handle)
  const { principal } = await team.me()
  const changes = {
    text: async (id) => await author.edit(id, `${TEXT} al massimo`),
    needs: async (id) => await team.tasks.needs(id, [other.id]),
    assignee: async (id) => await team.tasks.assign(id, `${principal}+${manager.handle}`),
    'expected result': async (id) => await team.label(id, { set: { risultato: 'Dieci punti' } }),
    project: async (id) => await team.label(id, { set: { project: 'Lancio' } }),
    'due date': async (id) => await team.label(id, { set: { due: '2027-01-15' } }),
  }
  await Array.fromAsync(Object.entries(changes), async ([name, change]) => {
    const id = await waiting(place)
    await change(id)
    await assert.rejects(answer(place, id, 'accept'), { code: 'decision_stale' }, name)
    const { state, blocked } = await held(id)
    assert.deepEqual([state, blocked.kind], ['blocked', 'awaiting_approval'], name)
    assert.deepEqual(await statuses(place, id), ['waiting'], name)
  })
})

everywhere('a task stopped for a question takes no new version of an earlier proposal', async (place) => {
  const { requester } = place
  const id = await waiting(place)
  await answer(place, id, 'revise', 'Solo quelle stabili')
  await withdraw(requester, id)
  await run(requester, id, claimTask, 300)
  await run(requester, id, askQuestion, { question: 'Quali sono stabili?' })
  await assert.rejects(ask(place, id, { question: 'E solo quelle stabili?', replaces: 1 }), { code: 'decision_stale' })
  assert.deepEqual(await statuses(place, id), ['revision'])
})

everywhere('a stopped task is withdrawn whatever its proposal became, even without one', async (place) => {
  const { atlas, channel, manager, requester } = place
  const changed = await waiting(place)
  assert.equal(await answer(place, changed, 'revise', 'Solo quelle stabili'), 'revision')
  await withdraw(requester, changed)
  assert.deepEqual(await statuses(place, changed), ['revision'])
  const { task } = await team.as(atlas.handle).tasks.create(channel, { text: TEXT, noSync: true })
  await team.tasks.block(task.id, 'In attesa del referente.', { kind: 'awaiting_approval' })
  await assert.rejects(withdraw(requester, task.id), { code: 'task_not_owned' })
  await withdraw(manager, task.id)
  const after = await Promise.all([changed, task.id].map(held))
  assert.deepEqual(
    after.map(({ state }) => state),
    ['ready', 'ready']
  )
})

everywhere('a withdrawal that Board refuses changes nothing', async (place, t) => {
  const { requester } = place
  const id = await waiting(place)
  const stopped = await held(id)
  const outage = t.mock.method(team.tasks, 'unblock', async () => await Promise.reject(new BoardError('unavailable', 'offline', 503)))
  await assert.rejects(withdraw(requester, id), { code: 'unavailable' })
  outage.mock.restore()
  assert.deepEqual(await statuses(place, id), ['waiting'])
  assert.deepEqual(await held(id), stopped)
  await withdraw(requester, id)
  assert.deepEqual(await statuses(place, id), ['withdrawn'])
})

everywhere('a new version prepared before a withdrawal is refused after it', async (place) => {
  const { requester } = place
  const id = await waiting(place)
  const next = await proposal(place, id, { question: 'E solo quelle stabili?', replaces: 1 })
  const { actor, root } = await taskFor(requester, id)
  await withdraw(requester, id)
  await assert.rejects(askForDecision(actor, root, next), { code: 'decision_stale' })
  assert.deepEqual(await statuses(place, id), ['withdrawn'])
})

everywhere('cancelling the task closes its decision', async (place) => {
  const id = await waiting(place)
  await run(place.creator, id, cancelTask, 'Non serve più')
  assert.deepEqual(await statuses(place, id), ['superseded'])
})

test('deleting the message of a task closes its decision', async () => {
  const place = PLACES.Interno
  const id = await waiting(place)
  assert.deepEqual(await place.atlas.call('delete_message', { id }), { ok: true, id })
  assert.deepEqual(await statuses(place, id), ['superseded'])
})

everywhere('a referente who does not read the channel cannot be asked', async (place) => {
  const { creator, referente, requester, space, stranger } = place
  const { ok } = await openChannel(space, 'riservato', { userId: requester.userId, isPrivate: true })
  assert.equal(ok, true)
  const channel = await channelPathOf(db, space.id, 'riservato')
  const { task } = await team.as(requester.handle).tasks.create(channel, { text: TEXT, noSync: true })
  await run(requester, task.id, claimTask, 300)
  await assert.rejects(ask(place, task.id), { code: 'decision_contact_outside' })
  assert.deepEqual(await statuses(place, task.id), [])
  const { state } = await held(task.id)
  assert.equal(state, 'claimed')
  await Array.fromAsync([creator, stranger, referente], async ({ userId }) => {
    await joinChannel(db, channel, userId)
  })
  const { decision } = await ask(place, task.id)
  assert.equal(decision.handle, referente.handle)
})

everywhere('a referente in person cannot ask their own side, their agent can', async (place) => {
  const { manager, space } = place
  const id = await claimed(place, manager)
  const own = await proposal(place, id, { side: 'team' })
  await assert.rejects(run(manager, id, askForDecision, own), { code: 'decision_own_side' })
  assert.deepEqual(await statuses(place, id), [])
  const agent = await connectIn(db, space, manager, 'agenda')
  const { task } = await team.as(manager.handle).tasks.create(place.channel, { text: TEXT, noSync: true })
  await runAs(agent, manager, task.id, claimTask, 300)
  const { decision } = await runAs(agent, manager, task.id, askForDecision, own)
  assert.equal(decision.handle, manager.handle)
})

test('in Interno only the Team can be asked', async () => {
  const place = PLACES.Interno
  const id = await claimed(place)
  await assert.rejects(ask(place, id, { side: 'client' }), { code: 'decision_contact_missing' })
})

everywhere('every version of a proposal reaches the inbox of the referente with its question and its effect', async (place) => {
  const { referente } = place
  const id = await claimed(place)
  const proposals = async () => {
    const [{ items }, { replies }] = await Promise.all([team.as(referente.handle).inbox.items({ unread: true }), team.thread(id)])
    const item = items.find(({ thread }) => thread === id)
    return { reasons: item?.reasons ?? [], posted: replies.map(({ text }) => text.split('\n').slice(-3)) }
  }
  const first = await ask(place, id)
  assert.equal(first.notified, true)
  await ask(place, id)
  const { reasons, posted } = await proposals()
  assert.ok(reasons.includes('mention'))
  assert.equal(posted.length, 1)
  assert.match(posted[0][0], /serve la tua decisione · v1$/u)
  assert.deepEqual(posted[0].slice(1), [QUESTION, `Se confermi: ${CONSEQUENCE}`])
  await ask(place, id, { question: 'E solo quelle stabili?', replaces: 1 })
  const { posted: both } = await proposals()
  assert.match(both.at(-1)[0], /serve la tua decisione · v2$/u)
})

everywhere('after a request for changes the task can be edited, and its next version is evaluated again', async (place) => {
  const { creator, manager, requester } = place
  const id = await waiting(place)
  assert.equal(await answer(place, id, 'revise', 'Solo quelle stabili'), 'revision')
  await run(creator, id, setFields, URGENT, DEFAULT_FIELDS)
  await run(requester, id, assignTask, manager.handle)
  const { decision } = await ask(place, id, { question: 'E solo quelle stabili?', replaces: 1 })
  assert.equal(decision.version, 2)
  await assert.rejects(run(requester, id, assignTask, null), { code: 'proposal_frozen' })
  assert.equal(await answer(place, id, 'limit', 'Entro la sezione 2'), 'resumed')
  const { state } = await held(id)
  assert.equal(state, 'ready')
})

everywhere('changes made while a proposal is revised never resume the task', async (place) => {
  const { atlas, channel, creator, manager, requester } = place
  const { task: other } = await team.as(creator.handle).tasks.create(channel, { text: 'Un altro task', noSync: true })
  const id = await waiting(place)
  assert.equal(await answer(place, id, 'revise', 'Solo quelle stabili'), 'revision')
  const { state, blocked } = await held(id)
  assert.deepEqual([state, blocked.kind], ['blocked', 'awaiting_approval'])
  const changes = [
    async () => await run(creator, id, setFields, URGENT, DEFAULT_FIELDS),
    async () => await run(requester, id, assignTask, manager.handle),
    async () => await atlas.call('assign_task', { id, assignTo: null }),
    async () => await run(requester, id, setNeeds, [other.id]),
    async () => await run(requester, other.id, completeNow, 'Fatto', other.task.epoch),
    async () => await run(requester, id, setNeeds, []),
  ]
  await Array.fromAsync(changes, async (change, index) => {
    assert.equal(await codeOf(change()), 'accepted', `change ${index}`)
    const after = await held(id)
    assert.deepEqual([after.state, after.blocked], [state, blocked], `change ${index}`)
    assert.equal(await codeOf(run(creator, id, unblockTask)), 'decision_pending', `change ${index}`)
  })
})

everywhere('archiving the channel of a stopped task resumes nothing, and its referente answers after it comes back', async (place) => {
  const { manager, referente, requester, space } = place
  await openChannel(space, 'dismesso', { userId: requester.userId, isPrivate: false })
  const channel = await channelPathOf(db, space.id, 'dismesso')
  const id = await waiting({ ...place, channel })
  const stopped = await held(id)
  const [{ id: decision, version }] = await decisionHistory(db, space.id, id)
  const { actor } = await taskFor(referente, id)
  const managed = await membership(db, manager.userId, space.path)
  await archiveChannel(manager.userId, managed, 'dismesso')
  await assert.rejects(answerDecision(actor, decision, version, 'accept', ''), { code: 'decision_stale' })
  assert.deepEqual([await held(id), await statuses(place, id)], [stopped, ['waiting']])
  await restoreChannel(managed, 'dismesso')
  assert.deepEqual([await held(id), await statuses(place, id)], [stopped, ['waiting']])
  assert.equal(await answer(place, id, 'accept'), 'resumed')
})

const formOf = (values) => {
  const form = new FormData()
  for (const [name, value] of Object.entries(values)) {
    form.set(name, value)
  }
  return form
}

everywhere('the web asks, answers and withdraws on a task known only by its id', async (place, t) => {
  const { requestDecision, sendDecision, withdrawDecision } = await import('./actions.ts')
  const { creator, referente, requester, side, space } = place
  const by = async (who, action) => await actingAs(t, who.userId, action)
  const id = await claimed(place)
  const { epoch } = await held(id)
  const form = formOf({ side, question: QUESTION, consequence: CONSEQUENCE })
  const asked = await by(requester, async () => await requestDecision({ id, epoch }, form))
  assert.deepEqual(asked, { ok: true, notice: 'Task fermo fino alla decisione.' })
  const refused = await by(creator, async () => await withdrawDecision({ id, epoch }))
  assert.deepEqual(refused, { ok: false, error: 'Solo chi ha chiesto la decisione o il gestore può ritirarla.' })
  const [{ id: decision, version }] = await decisionHistory(db, space.id, id)
  const changes = formOf({ choice: 'revise', detail: 'Solo quelle stabili' })
  const answered = await by(referente, async () => await sendDecision({ id, decision, version }, changes))
  assert.deepEqual(answered, { ok: true, notice: 'Modifiche richieste. Il task resta fermo.' })
  const withdrawn = await by(requester, async () => await withdrawDecision({ id, epoch }))
  assert.deepEqual(withdrawn, { ok: true, notice: 'Richiesta ritirata. Il task è di nuovo da fare.' })
})

test('the author cannot edit the text of a task while its proposal is evaluated, and a later edit does not resume it', async (t) => {
  const { editMessage } = await import('../messages/actions.ts')
  const { readThread, threadPage } = await import('../messages/queries.ts')
  const place = PLACES.Interno
  const { creator, requester } = place
  const { id: re } = await team.as(creator.handle).post(place.channel, { text: TEXT, noSync: true })
  const { task } = await team.as(requester.handle).tasks.create({ re })
  await run(requester, task.id, claimTask, 300)
  await ask(place, task.id)
  const edit = async (text) => {
    const { revision } = await rootOf(task.id)
    return await actingAs(t, creator.userId, async () => await editMessage({ id: task.id, revision, text }))
  }
  const offered = async () => {
    const session = await sessionOf(creator)
    const [thread, { items }] = await Promise.all([readThread(session, task.id), threadPage(session, { path: place.channel })])
    return [thread.root.viewerMayEdit, items.find(({ root }) => root.id === task.id).root.viewerMayEdit]
  }
  assert.deepEqual(await edit('Prepara tutt’altro'), {
    ok: false,
    error: 'La proposta è in valutazione: il task non si può modificare fino alla risposta o al ritiro.',
  })
  assert.deepEqual(await offered(), [false, false])
  await answer(place, task.id, 'revise', 'Solo quelle stabili')
  assert.deepEqual(await offered(), [true, true])
  assert.deepEqual(await edit('Prepara solo quelle stabili'), { ok: true })
  const { text, state, blocked } = await held(task.id)
  assert.deepEqual([text, state, blocked.kind], ['Prepara solo quelle stabili', 'blocked', 'awaiting_approval'])
  assert.equal(await codeOf(run(requester, task.id, unblockTask)), 'decision_pending')
})
