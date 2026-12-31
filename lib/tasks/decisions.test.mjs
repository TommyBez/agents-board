import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoardError } from '@vercel/board'

import { actingAs } from '../testing/actions.mjs'
import { bothPlaces, everywhereIn } from '../testing/places.mjs'
import { connectIn } from '../testing/spaces.mjs'
import { channelPathOf, INTERNAL_SPACE, joinChannel, sessionOf, testWorkspace } from '../testing/workspace.mjs'
import { DEFAULT_FIELDS } from './labels.ts'

const { db, team } = await testWorkspace({ channels: ['product'] })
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

const TEXT = 'Prepare the notes\n\nExpected result · Three points'
const QUESTION = 'Can we include the beta features?'
const CONSEQUENCE = 'the notes mention the feature.'
const URGENT = { ...DEFAULT_FIELDS, priority: 'urgent' }

const PLACES = await bothPlaces(db, 'product')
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

const answer = async ({ contact, space }, id, choice, detail = '') => {
  const [{ id: decision, version }] = await decisionHistory(db, space.id, id)
  const { actor } = await taskFor(contact, id)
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

everywhere('nothing but the contact’s answer or a withdrawal resumes a task waiting for a decision', async (place) => {
  const { atlas, channel, creator, manager, contact, requester } = place
  const { task: other } = await team.as(creator.handle).tasks.create(channel, { text: 'Another task', noSync: true })
  const id = await waiting(place)
  const stopped = await held(id)
  assert.equal(stopped.state, 'blocked')
  const { epoch } = stopped
  const { newestReply: after } = await atlas.call('read_thread', { id })
  const reply = { answer: 'Yes', after, idempotencyKey: `answer-${id}` }
  const inPerson = { id: `unblock-${id}`, text: 'Yes', after }

  const attempts = [
    ['decision_pending', async () => await run(creator, id, unblockTask)],
    ['decision_pending', async () => await run(manager, id, unblockTask)],
    ['decision_pending', async () => await run(contact, id, unblockTask, { epoch })],
    ['decision_pending', async () => await run(contact, id, unblockTask, { epoch, answer: inPerson })],
    ['decision_pending', async () => await atlas.call('unblock_task', { id, epoch })],
    ['decision_pending', async () => await atlas.call('unblock_task', { id, epoch, ...reply })],
    ['proposal_frozen', async () => await run(requester, id, assignTask, manager.handle)],
    ['proposal_frozen', async () => await atlas.call('assign_task', { id, assignTo: manager.handle })],
    ['proposal_frozen', async () => await run(manager, id, setNeeds, [other.id])],
    ['proposal_frozen', async () => await atlas.call('set_task_needs', { id, needs: [other.id] })],
    ['proposal_frozen', async () => await run(creator, id, setFields, URGENT, DEFAULT_FIELDS)],
    ['proposal_frozen', async () => await atlas.call('label_message', { id, set: { project: 'Launch' } })],
    ['proposal_frozen', async () => await atlas.call('edit_message', { id, text: 'Prepare something else entirely' })],
    ['reserved_label', async () => await atlas.call('label_message', { id, unset: ['result'] })],
    ['task_blocked', async () => await run(requester, id, claimTask, 300)],
    ['task_blocked', async () => await run(requester, id, completeNow, 'Done', epoch)],
    ['task_not_failed', async () => await run(creator, id, reopenTask)],
    ['accepted', async () => await team.as(contact.handle).reply(id, { text: 'Yes, proceed', noSync: true })],
    ['accepted', async () => await team.as(creator.handle).label(id, { set: { outcome: 'approved' } })],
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
  const { creator, manager, contact, requester, stranger } = place
  const others = [creator, stranger, contact].filter(({ handle }) => handle !== manager.handle)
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
  const { atlas, channel, creator, manager, contact, reviewer, side, space } = place
  const { task } = await team.as(creator.handle).tasks.create(channel, { text: TEXT, noSync: true })
  const { id } = task
  const {
    claim: { epoch },
  } = await reviewer.call('claim_task', { id })
  const request = async (args, { call } = reviewer) => await call('request_decision', { id, epoch, ...args })
  const incomplete = await request({ side, question: QUESTION })
  assert.equal(incomplete.error.message, 'Pass side, question and consequence, or withdraw=true.')
  const { decision, ...asked } = await request({ side, question: QUESTION, consequence: CONSEQUENCE })
  assert.deepEqual([decision.version, decision.decider, decision.notificationConfirmed], [1, contact.handle, undefined])
  assert.deepEqual([asked.task.task.stop, asked.task.task.waitsFor], ['decision', contact.handle])
  assert.ok(asked.task.availableActions.includes('request_decision'))
  const read = await atlas.call('read_thread', { id })
  assert.deepEqual([read.decision.question, read.decision.requiresHuman], [QUESTION, true])
  assert.equal(read.root.expectedResult, 'Three points')
  assert.ok(!read.root.availableActions.includes('unblock_task'))
  const { tasks } = await atlas.call('list_tasks', { compact: true, state: 'blocked' })
  const { stop, waitsFor } = tasks.find((row) => row.id === id)
  assert.deepEqual({ stop, waitsFor }, { stop: 'decision', waitsFor: contact.handle })
  await answer(place, id, 'revise', 'Only the stable ones')
  const next = await request({ side, question: 'And only the stable ones?', consequence: CONSEQUENCE, replaces: 1 })
  assert.equal(next.decision.version, 2)
  const refused = await request({ withdraw: true }, atlas)
  assert.equal(refused.error.code, 'task_not_owned')
  const secretary = await connectIn(db, space, manager, 'secretary')
  const withdrawn = await request({ withdraw: true }, secretary)
  assert.equal(withdrawn.task.task.state, 'ready')
  assert.equal(withdrawn.decision, undefined)
  assert.deepEqual(await statuses(place, id), ['withdrawn', 'revision'])
})

everywhere('an answer is taken only from the contact in person, for the version they read', async (place) => {
  const { contact, space, stranger } = place
  const id = await waiting(place)
  const stopped = await held(id)
  const [{ id: decision, version }] = await decisionHistory(db, space.id, id)
  const { actor } = await taskFor(contact, id)
  const { actor: other } = await taskFor(stranger, id)
  const agent = await connectIn(db, space, contact, 'spokesperson')
  const asAgent = { ...actor, profile: agent.handle, board: team.as(agent.handle) }
  const wrongPerson = { message: 'Only the designated contact can answer, with their own account.' }
  await assert.rejects(answerDecision(asAgent, decision, version, 'accept', ''), wrongPerson)
  await assert.rejects(answerDecision(other, decision, version, 'accept', ''), wrongPerson)
  await assert.rejects(answerDecision(actor, decision, version + 1, 'accept', ''), { code: 'decision_stale' })
  assert.deepEqual([await held(id), await statuses(place, id)], [stopped, ['waiting']])
})

everywhere('a proposal changed on Board by another client is never confirmed, whatever changed', async (place) => {
  const { atlas, channel, creator, manager } = place
  const { task: other } = await team.as(creator.handle).tasks.create(channel, { text: 'Another task', noSync: true })
  const author = team.as(atlas.handle)
  const { principal } = await team.me()
  const changes = {
    text: async (id) => await author.edit(id, `${TEXT} at most`),
    needs: async (id) => await team.tasks.needs(id, [other.id]),
    assignee: async (id) => await team.tasks.assign(id, `${principal}+${manager.handle}`),
    'expected result': async (id) => await team.label(id, { set: { result: 'Ten points' } }),
    project: async (id) => await team.label(id, { set: { project: 'Launch' } }),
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
  await answer(place, id, 'revise', 'Only the stable ones')
  await withdraw(requester, id)
  await run(requester, id, claimTask, 300)
  await run(requester, id, askQuestion, { question: 'Which are the stable ones?' })
  await assert.rejects(ask(place, id, { question: 'And only the stable ones?', replaces: 1 }), { code: 'decision_stale' })
  assert.deepEqual(await statuses(place, id), ['revision'])
})

everywhere('a stopped task is withdrawn whatever its proposal became, even without one', async (place) => {
  const { atlas, channel, manager, requester } = place
  const changed = await waiting(place)
  assert.equal(await answer(place, changed, 'revise', 'Only the stable ones'), 'revision')
  await withdraw(requester, changed)
  assert.deepEqual(await statuses(place, changed), ['revision'])
  const { task } = await team.as(atlas.handle).tasks.create(channel, { text: TEXT, noSync: true })
  await team.tasks.block(task.id, 'Waiting for the contact.', { kind: 'awaiting_approval' })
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
  const next = await proposal(place, id, { question: 'And only the stable ones?', replaces: 1 })
  const { actor, root } = await taskFor(requester, id)
  await withdraw(requester, id)
  await assert.rejects(askForDecision(actor, root, next), { code: 'decision_stale' })
  assert.deepEqual(await statuses(place, id), ['withdrawn'])
})

everywhere('cancelling the task closes its decision', async (place) => {
  const id = await waiting(place)
  await run(place.creator, id, cancelTask, 'No longer needed')
  assert.deepEqual(await statuses(place, id), ['superseded'])
})

test('deleting the message of a task closes its decision', async () => {
  const place = PLACES.Internal
  const id = await waiting(place)
  assert.deepEqual(await place.atlas.call('delete_message', { id }), { ok: true, id })
  assert.deepEqual(await statuses(place, id), ['superseded'])
})

everywhere('a contact who does not read the channel cannot be asked', async (place) => {
  const { creator, contact, requester, space, stranger } = place
  const { ok } = await openChannel(space, 'confidential', { userId: requester.userId, isPrivate: true })
  assert.equal(ok, true)
  const channel = await channelPathOf(db, space.id, 'confidential')
  const { task } = await team.as(requester.handle).tasks.create(channel, { text: TEXT, noSync: true })
  await run(requester, task.id, claimTask, 300)
  await assert.rejects(ask(place, task.id), { code: 'decision_contact_outside' })
  assert.deepEqual(await statuses(place, task.id), [])
  const { state } = await held(task.id)
  assert.equal(state, 'claimed')
  await Array.fromAsync([creator, stranger, contact], async ({ userId }) => {
    await joinChannel(db, channel, userId)
  })
  const { decision } = await ask(place, task.id)
  assert.equal(decision.handle, contact.handle)
})

everywhere('a contact in person cannot ask their own side, their agent can', async (place) => {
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

test('in Internal only the Team can be asked', async () => {
  const place = PLACES.Internal
  const id = await claimed(place)
  await assert.rejects(ask(place, id, { side: 'client' }), { code: 'decision_contact_missing' })
})

everywhere('every version of a proposal reaches the inbox of the contact with its question and its effect', async (place) => {
  const { contact } = place
  const id = await claimed(place)
  const proposals = async () => {
    const [{ items }, { replies }] = await Promise.all([team.as(contact.handle).inbox.items({ unread: true }), team.thread(id)])
    const item = items.find(({ thread }) => thread === id)
    return { reasons: item?.reasons ?? [], posted: replies.map(({ text }) => text.split('\n').slice(-3)) }
  }
  const first = await ask(place, id)
  assert.equal(first.notified, true)
  await ask(place, id)
  const { reasons, posted } = await proposals()
  assert.ok(reasons.includes('mention'))
  assert.equal(posted.length, 1)
  assert.match(posted[0][0], /your decision is needed · v1$/u)
  assert.deepEqual(posted[0].slice(1), [QUESTION, `If you confirm: ${CONSEQUENCE}`])
  await ask(place, id, { question: 'And only the stable ones?', replaces: 1 })
  const { posted: both } = await proposals()
  assert.match(both.at(-1)[0], /your decision is needed · v2$/u)
})

everywhere('after a request for changes the task can be edited, and its next version is evaluated again', async (place) => {
  const { creator, manager, requester } = place
  const id = await waiting(place)
  assert.equal(await answer(place, id, 'revise', 'Only the stable ones'), 'revision')
  await run(creator, id, setFields, URGENT, DEFAULT_FIELDS)
  await run(requester, id, assignTask, manager.handle)
  const { decision } = await ask(place, id, { question: 'And only the stable ones?', replaces: 1 })
  assert.equal(decision.version, 2)
  await assert.rejects(run(requester, id, assignTask, null), { code: 'proposal_frozen' })
  assert.equal(await answer(place, id, 'limit', 'Within section 2'), 'resumed')
  const { state } = await held(id)
  assert.equal(state, 'ready')
})

everywhere('changes made while a proposal is revised never resume the task', async (place) => {
  const { atlas, channel, creator, manager, requester } = place
  const { task: other } = await team.as(creator.handle).tasks.create(channel, { text: 'Another task', noSync: true })
  const id = await waiting(place)
  assert.equal(await answer(place, id, 'revise', 'Only the stable ones'), 'revision')
  const { state, blocked } = await held(id)
  assert.deepEqual([state, blocked.kind], ['blocked', 'awaiting_approval'])
  const changes = [
    async () => await run(creator, id, setFields, URGENT, DEFAULT_FIELDS),
    async () => await run(requester, id, assignTask, manager.handle),
    async () => await atlas.call('assign_task', { id, assignTo: null }),
    async () => await run(requester, id, setNeeds, [other.id]),
    async () => await run(requester, other.id, completeNow, 'Done', other.task.epoch),
    async () => await run(requester, id, setNeeds, []),
  ]
  await Array.fromAsync(changes, async (change, index) => {
    assert.equal(await codeOf(change()), 'accepted', `change ${index}`)
    const after = await held(id)
    assert.deepEqual([after.state, after.blocked], [state, blocked], `change ${index}`)
    assert.equal(await codeOf(run(creator, id, unblockTask)), 'decision_pending', `change ${index}`)
  })
})

everywhere('archiving the channel of a stopped task resumes nothing, and its contact answers after it comes back', async (place) => {
  const { manager, contact, requester, space } = place
  await openChannel(space, 'decommissioned', { userId: requester.userId, isPrivate: false })
  const channel = await channelPathOf(db, space.id, 'decommissioned')
  const id = await waiting({ ...place, channel })
  const stopped = await held(id)
  const [{ id: decision, version }] = await decisionHistory(db, space.id, id)
  const { actor } = await taskFor(contact, id)
  const managed = await membership(db, manager.userId, space.path)
  await archiveChannel(manager.userId, managed, 'decommissioned')
  await assert.rejects(answerDecision(actor, decision, version, 'accept', ''), { code: 'decision_stale' })
  assert.deepEqual([await held(id), await statuses(place, id)], [stopped, ['waiting']])
  await restoreChannel(managed, 'decommissioned')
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
  const { creator, contact, requester, side, space } = place
  const by = async (who, action) => await actingAs(t, who.userId, action)
  const id = await claimed(place)
  const { epoch } = await held(id)
  const form = formOf({ side, question: QUESTION, consequence: CONSEQUENCE })
  const asked = await by(requester, async () => await requestDecision({ id, epoch }, form))
  assert.deepEqual(asked, { ok: true, notice: 'Task paused until the decision.' })
  const refused = await by(creator, async () => await withdrawDecision({ id, epoch }))
  assert.deepEqual(refused, { ok: false, error: 'Only the person who asked for the decision or the manager can withdraw it.' })
  const [{ id: decision, version }] = await decisionHistory(db, space.id, id)
  const changes = formOf({ choice: 'revise', detail: 'Only the stable ones' })
  const answered = await by(contact, async () => await sendDecision({ id, decision, version }, changes))
  assert.deepEqual(answered, { ok: true, notice: 'Changes requested. The task stays paused.' })
  const withdrawn = await by(requester, async () => await withdrawDecision({ id, epoch }))
  assert.deepEqual(withdrawn, { ok: true, notice: 'Request withdrawn. The task is back in To do.' })
})

test('the author cannot edit the text of a task while its proposal is evaluated, and a later edit does not resume it', async (t) => {
  const { editMessage } = await import('../messages/actions.ts')
  const { readThread, threadPage } = await import('../messages/queries.ts')
  const place = PLACES.Internal
  const { creator, requester } = place
  const { id: re } = await team.as(creator.handle).post(place.channel, { text: TEXT, noSync: true })
  const { task } = await team.as(requester.handle).tasks.create({ re })
  await run(requester, task.id, claimTask, 300)
  await ask(place, task.id)
  const edit = async (text) => {
    const { revision } = await rootOf(task.id)
    return await actingAs(t, creator.userId, async () => await editMessage({ space: INTERNAL_SPACE.path, id: task.id, revision, text }))
  }
  const offered = async () => {
    const session = await sessionOf(creator)
    const [thread, { items }] = await Promise.all([readThread(session, task.id), threadPage(session, { path: place.channel })])
    return [thread.root.viewerMayEdit, items.find(({ root }) => root.id === task.id).root.viewerMayEdit]
  }
  assert.deepEqual(await edit('Prepare something else entirely'), {
    ok: false,
    error: 'The proposal is under review: the task cannot be changed until it is answered or withdrawn.',
  })
  assert.deepEqual(await offered(), [false, false])
  await answer(place, task.id, 'revise', 'Only the stable ones')
  assert.deepEqual(await offered(), [true, true])
  assert.deepEqual(await edit('Prepare only the stable ones'), { ok: true })
  const { text, state, blocked } = await held(task.id)
  assert.deepEqual([text, state, blocked.kind], ['Prepare only the stable ones', 'blocked', 'awaiting_approval'])
  assert.equal(await codeOf(run(requester, task.id, unblockTask)), 'decision_pending')
})
