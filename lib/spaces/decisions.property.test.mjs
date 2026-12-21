import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { BoardError } from '@vercel/board'
import { assert as assertProperty, asyncModelRun, asyncProperty, commands, constant, constantFrom, nat, oneof, record } from 'fast-check'

import { addClient, createPilot } from '../testing/spaces.mjs'
import { expireDecision } from '../testing/time.mjs'
import { createMember, joinSpace, reinstate, suspend, testWorkspace } from '../testing/workspace.mjs'

const SEED = 20_261
const RUNS = 200
const MAX_COMMANDS = 60

const { db, team } = await testWorkspace({ sharedBoard: true })
const { humanActor } = await import('./actor.ts')
const { answerDecision, decisionHistory, deliverDecision, requestDecision, withdrawDecisions } = await import('./decisions.ts')
const { appointLead } = await import('./manage.ts')
const { assignRequest } = await import('./work.ts')
const { assignTask, blockTask, cancelTask, claimTask, taskRootOf } = await import('../tasks/commands.ts')
const { assigneeRecord } = await import('../tasks/assignment.ts')
const { taskAssignee } = await import('../tasks/policy.ts')
const { AWAITING_APPROVAL } = await import('../tasks/state.ts')

const REFUSALS = new Set(['BoardError', 'SpaceError', 'SpaceRefusalError', 'TaskRefusalError'])
const CHOICES = ['accept', 'limit', 'revise']
const OPEN = new Set(['preparing', 'waiting', 'answered'])
const NO_TROUBLE = { at: 'never' }
const isOpen = ({ status }) => OPEN.has(status)

const { studio, space, customer, path } = await createPilot(db)
const substitute = await addClient(db, space, 'elena')
const author = await addClient(db, space, 'bruno')
const colleague = { userId: await createMember(db, 'marta'), handle: 'marta' }
await joinSpace(db, colleague.userId, space.id, 'team')
const contacts = [customer, substitute]
const actors = new Map(
  await Array.fromAsync([studio, author, ...contacts], async (person) => [person.handle, await humanActor(person, path)])
)
const userIds = new Map(contacts.map(({ handle, userId }) => [handle, userId]))
const otherOf = (handle, pair) => pair.find((name) => name !== handle)
const contactNames = contacts.map(({ handle }) => handle)
const colleagues = [studio.handle, colleague.handle]

const outage = () => new BoardError('unavailable', 'injected outage', 503)
const attempt = async (work) => {
  try {
    return await work()
  } catch (error) {
    if (!REFUSALS.has(error.name)) {
      throw error
    }
    return 'refused'
  }
}

const withTrouble = async (kind, work) => {
  if (kind === 'refused') {
    throw outage()
  }
  const result = await work()
  if (kind === 'lost') {
    throw outage()
  }
  return result
}

const rootOf = async (taskId) => {
  const { message } = await team.thread(taskId)
  return taskRootOf(message)
}

const latest = (model) => model.decisions.at(-1)
const inCharge = (model, decision) => decision.decider === model.lead && !model.suspended.has(model.lead)
const contactNow = (model) => (model.suspended.has(model.lead) ? null : model.lead)
const asAsked = (model, decision) => decision.text === model.text && decision.assignee === model.assignee
const isBlockedOn = (model, decision) => model.state === 'blocked' && decision.epoch === model.epoch && asAsked(model, decision)

const supersedeOpen = (model) => {
  for (const decision of model.decisions.filter(isOpen)) {
    decision.status = 'superseded'
  }
}

const changes = {
  edit: {
    can: (model) => model.state !== 'canceled',
    act: async (model, { taskId }) => {
      const { revision } = await rootOf(taskId)
      await team.as(author.handle).edit(taskId, `Obiettivo ${model.edits + 1}`, { revision })
    },
    expect: (model) => {
      model.edits += 1
      model.text = `Obiettivo ${model.edits}`
    },
  },
  reassign: {
    can: (model) => model.state === 'ready' || model.state === 'blocked',
    act: async (model, { taskId }) => {
      const next = otherOf(model.assignee, colleagues)
      if (model.state === 'ready') {
        await assignTask(actors.get(author.handle), await rootOf(taskId), next)
      } else {
        const assigned = await assigneeRecord(team, next)
        await team.tasks.assign(taskId, assigned.for)
      }
    },
    expect: (model) => {
      model.assignee = otherOf(model.assignee, colleagues)
    },
  },
  cancel: {
    can: (model) => model.state !== 'canceled',
    act: async (_, { taskId }) => {
      await cancelTask(actors.get(author.handle), await rootOf(taskId), 'Non serve più')
    },
    expect: (model) => {
      model.state = 'canceled'
      supersedeOpen(model)
    },
  },
  cancelOnBoard: {
    can: (model) => model.state !== 'canceled',
    act: async (_, { taskId }) => {
      await team.tasks.cancel(taskId, 'Non serve più')
    },
    expect: (model) => {
      model.state = 'canceled'
    },
  },
  suspendContact: {
    can: (model) => !model.suspended.has(model.lead),
    act: async (model) => {
      await suspend(db, userIds.get(model.lead))
    },
    expect: (model) => {
      model.suspended.add(model.lead)
    },
  },
  reinstateContact: {
    can: (model) => model.suspended.has(model.lead),
    act: async (model) => {
      await reinstate(db, userIds.get(model.lead))
    },
    expect: (model) => {
      model.suspended.delete(model.lead)
    },
  },
  replaceContact: {
    can: () => true,
    act: async (model) => {
      await appointLead(studio.userId, path, userIds.get(otherOf(model.lead, contactNames)))
    },
    expect: (model) => {
      model.lead = otherOf(model.lead, contactNames)
      supersedeOpen(model)
    },
  },
  withdraw: {
    can: (model) => model.decisions.some(isOpen),
    act: async (_, { taskId }) => {
      await withdrawDecisions(db, space.id, { taskId })
    },
    expect: supersedeOpen,
  },
  expire: {
    can: (model) => model.decisions.some(isOpen) && !latest(model).expired,
    act: async (model) => {
      await expireDecision(db, latest(model).id)
    },
    expect: (model) => {
      latest(model).expired = true
    },
  },
}

const applyChange = (model, name) => {
  if (changes[name].can(model)) {
    changes[name].expect(model)
  }
}

const boardWithTrouble = (board, model, real, trouble) => {
  const interrupt = async (moment) => {
    if (trouble.at === moment && real.armed) {
      real.armed = false
      if (changes[trouble.change].can(model)) {
        await changes[trouble.change].act(model, real)
      }
    }
  }
  const readThread = team.thread
  const unblockTask = team.tasks.unblock
  const thread = mock.method(team, 'thread', async (...args) => {
    if (real.posted) {
      await interrupt('rereading')
    }
    const found = await readThread(...args)
    await interrupt('reading')
    return found
  })
  const unblock = mock.method(team.tasks, 'unblock', async (...args) => {
    real.unblockAttempts += 1
    return await withTrouble(trouble.at === 'unblock' ? trouble.kind : null, async () => {
      const task = await unblockTask(...args)
      real.unblocked.add(real.delivering)
      return task
    })
  })
  const reply = async (...args) => {
    const message = await withTrouble(trouble.at === 'reply' ? trouble.kind : null, async () => await board.reply(...args))
    await interrupt('posting')
    real.posted = true
    return message
  }
  const restore = () => {
    thread.mock.restore()
    unblock.mock.restore()
  }
  return { board: { ...board, reply }, restore }
}

const respond = async (model, real, { decision, by, trouble }, work) => {
  const actor = actors.get(by)
  Object.assign(real, { armed: true, posted: false, delivering: decision.id })
  const { board, restore } = boardWithTrouble(actor.board, model, real, trouble)
  try {
    return await attempt(async () => await work({ ...actor, board }))
  } finally {
    restore()
  }
}

const expectUnblock = (model, decision, fault) => {
  const { reached } = model
  model.unblockAttempts += 1
  if (fault) {
    reached.add(`unblock ${fault}`)
  }
  if (fault === 'refused') {
    return
  }
  model.state = 'ready'
  decision.unblocked = true
  if (fault === 'lost') {
    return
  }
  decision.status = 'resumed'
  reached.add(`resumed on ${decision.choice}`)
  if (decision.epoch > 1) {
    reached.add('resumed in a later epoch')
  }
}

const expectOutcome = (model, decision, trouble) => {
  const { reached } = model
  if (decision.status !== 'answered' || !inCharge(model, decision)) {
    reached.add(`answer withdrawn or contact lost while ${trouble.at}`)
    if (decision.choice === 'revise') {
      reached.add('request for changes withdrawn or contact lost while posting')
    }
    return 'answered'
  }
  if (decision.choice === 'revise') {
    decision.status = 'revision'
    reached.add('revision')
  } else if (isBlockedOn(model, decision)) {
    expectUnblock(model, decision, trouble.at === 'unblock' ? trouble.kind : null)
  } else {
    decision.status = 'superseded'
    reached.add(`task changed while ${trouble.at}`)
  }
  return decision.status
}

const expectRefusedDelivery = ({ reached }, { status, decider }, by) => {
  if (!OPEN.has(status)) {
    reached.add('delivery of a closed decision refused')
  } else if (status === 'answered' && by === decider) {
    reached.add('delivery refused to a suspended contact')
  }
  return 'refused'
}

const expectDeliveryToAChangedTask = (model, decision) => {
  const movedOn = model.state === 'ready' || model.state === 'claimed'
  const recovered = decision.unblocked && movedOn && asAsked(model, decision)
  if (model.state === 'blocked' && decision.epoch < model.epoch && asAsked(model, decision)) {
    model.reached.add('answer to an earlier epoch not used')
  }
  decision.status = recovered ? 'resumed' : 'superseded'
  model.reached.add(recovered ? 'recovered after a lost unblock' : 'superseded on delivery')
  return decision.status
}

const expectDelivery = (model, decision, by, trouble) => {
  if (decision.status !== 'answered' || by !== decision.decider || !inCharge(model, decision)) {
    return expectRefusedDelivery(model, decision, by)
  }
  if (!isBlockedOn(model, decision)) {
    return expectDeliveryToAChangedTask(model, decision)
  }
  if (decision.replies === 1) {
    model.reached.add('delivered again after the reply')
  }
  if (trouble.at === 'reply') {
    model.reached.add(`reply ${trouble.kind}`)
  }
  if (trouble.at === 'reply' && trouble.kind === 'refused') {
    return 'answered'
  }
  decision.replies = 1
  if (trouble.at === 'reply') {
    return 'answered'
  }
  if (trouble.at === 'posting' || (trouble.at === 'rereading' && decision.choice !== 'revise')) {
    applyChange(model, trouble.change)
  }
  return expectOutcome(model, decision, trouble)
}

const expectAnswer = (model, { decision, by, choice, trouble }) => {
  const { reached } = model
  if (by !== decision.decider || decision.status !== 'waiting' || !inCharge(model, decision)) {
    reached.add(isOpen(decision) ? 'answer of the wrong person refused' : 'answer to a closed decision refused')
    return 'refused'
  }
  const stood = isBlockedOn(model, decision)
  if (trouble.at === 'reading') {
    applyChange(model, trouble.change)
  }
  if (!stood) {
    reached.add('answer to a changed task refused')
    return 'refused'
  }
  if (decision.status !== 'waiting' || !inCharge(model, decision)) {
    reached.add('contact lost while answering')
    return 'refused'
  }
  if (decision.expired) {
    reached.add('late answer refused')
    return 'refused'
  }
  Object.assign(decision, { status: 'answered', choice })
  return expectDelivery(model, decision, by, trouble)
}

const isSameRequest = (model, last, question) =>
  isOpen(last) &&
  !last.expired &&
  last.question === question &&
  last.decider === contactNow(model) &&
  asAsked(model, last) &&
  (last.status === 'preparing' || isBlockedOn(model, last))

const mayAsk = (model, last, replaces) => {
  if (model.assignee !== studio.handle) {
    return false
  }
  const replaceable = replaces && last?.status !== 'answered' && last?.status !== 'resumed'
  return model.state === 'claimed' || (model.state === 'blocked' && replaceable)
}

const expectRequest = (model, { question, replaces, trouble }) => {
  const { reached } = model
  let last = latest(model)
  if (last && isSameRequest(model, last, question)) {
    reached.add(`same request repeated while ${last.status}`)
  } else if (mayAsk(model, last, replaces)) {
    if (last && isOpen(last)) {
      last.status = 'superseded'
      reached.add('open decision replaced')
    }
    last = {
      question,
      version: model.decisions.length + 1,
      epoch: model.epoch,
      text: model.text,
      assignee: model.assignee,
      decider: contactNow(model),
      status: 'preparing',
      choice: null,
      expired: false,
      replies: 0,
      unblocked: false,
    }
    model.decisions.push(last)
  } else {
    reached.add('request refused')
    return
  }
  if (last.status !== 'preparing' || model.state === 'canceled') {
    return
  }
  if (model.state === 'claimed') {
    if (trouble !== 'refused') {
      model.state = 'blocked'
    }
    if (trouble) {
      reached.add(`block ${trouble}`)
      return
    }
  }
  last.status = 'waiting'
  if (last.decider === null) {
    reached.add('waiting without a contact')
  }
}

const countReplies = (thread, { version }) => thread.replies.filter(({ text }) => text.startsWith(`Decisione v${version} · `)).length

const readStore = async ({ taskId }) => {
  const [rows, thread] = await Promise.all([decisionHistory(space.id, taskId), team.thread(taskId)])
  const { message } = thread
  const decisions = rows.toReversed()
  return {
    task: { state: message.task.state, epoch: message.task.epoch, text: message.text, assignee: taskAssignee(message) },
    decisions,
    replies: decisions.map((row) => countReplies(thread, row)),
  }
}

const assertInvariants = (model, real, before, after) => {
  assert.ok(after.decisions.filter(isOpen).length <= 1, 'more than one open decision')
  assert.ok(
    after.replies.every((count) => count <= 1),
    'a reply was posted twice'
  )
  for (const closed of before.decisions.filter((row) => !isOpen(row))) {
    const now = after.decisions.find(({ id }) => id === closed.id)
    assert.equal(now?.status, closed.status, `closed decision v${closed.version} changed`)
  }
  for (const { id, version } of after.decisions.filter(({ status }) => status === 'resumed')) {
    assert.ok(real.unblocked.has(id), `v${version} is recorded as resumed but its task was never unblocked`)
  }
  if (before.task.state === 'blocked' && after.task.state === 'ready') {
    const row = after.decisions.find(({ id }) => id === real.delivering)
    assert.ok(row.choice === 'accept' || row.choice === 'limit', `unblocked on ${row.choice}`)
    assert.equal(row.epoch, after.task.epoch, 'unblocked in another epoch')
    assert.deepEqual(after.task, { ...before.task, state: 'ready' }, 'unblocked with another request')
    assert.equal(real.asked.get(row.id), after.task.text, 'unblocked with another text')
    assert.equal(row.handle, contactNow(model), 'unblocked without an active contact')
  }
}

const verify = async (model, real) => {
  const before = real.stored
  const after = await readStore(real)
  for (const { id } of after.decisions.slice(before.decisions.length)) {
    real.asked.set(id, after.task.text)
  }
  assertInvariants(model, real, before, after)
  const { state, epoch, text, assignee } = model
  assert.deepEqual(after.task, { state, epoch, text, assignee })
  assert.deepEqual(
    after.decisions.map(({ version, status, choice, handle }, index) => ({
      version,
      status,
      choice,
      decider: handle,
      replies: after.replies[index],
    })),
    model.decisions.map(({ version, status, choice, decider, replies }) => ({ version, status, choice, decider, replies }))
  )
  assert.equal(real.unblockAttempts, model.unblockAttempts, 'attempts to unblock the task')
  for (const [index, decision] of model.decisions.entries()) {
    decision.id = after.decisions[index].id
  }
  real.stored = after
}

const command = (label, { can, act, expect }) => ({
  check: can,
  run: async (model, real) => {
    const outcome = await act(model, real)
    const expected = expect(model)
    await verify(model, real)
    assert.equal(outcome, expected, 'what the caller was told')
  },
  toString: () => label,
})

const change = (name) =>
  command(name, {
    ...changes[name],
    expect: (model) => {
      changes[name].expect(model)
      model.reached.add(name)
    },
  })

const claim = command('claim', {
  can: (model) => model.state === 'ready' && model.assignee === studio.handle,
  act: async (_, { taskId }) => {
    await claimTask(actors.get(studio.handle), await rootOf(taskId), 300)
  },
  expect: (model) => {
    model.state = 'claimed'
    model.epoch += 1
  },
})

const blockWithoutAsking = command('blockWithoutAsking', {
  can: (model) => model.state === 'claimed' && latest(model)?.status === 'answered',
  act: async (_, { taskId }) => {
    await blockTask(actors.get(studio.handle), await rootOf(taskId), { reason: 'Serve una conferma', kind: AWAITING_APPROVAL })
  },
  expect: (model) => {
    model.state = 'blocked'
  },
})

const failingBlock = (board, trouble) => ({
  ...board,
  tasks: {
    ...board.tasks,
    held: (...args) => {
      const held = board.tasks.held(...args)
      return { ...held, block: async (...input) => await withTrouble(trouble, async () => await held.block(...input)) }
    },
  },
})

const mayUsefullyAsk = ({ state, decisions }) => state === 'claimed' || (state === 'blocked' && decisions.at(-1)?.status !== 'answered')

const request = ({ again, replaces, trouble, anytime }) => {
  const questionIn = (model) => (again ? latest(model)?.question : undefined) ?? `Domanda ${model.decisions.length + 1}?`
  return command(
    `request(${again ? 'same' : 'new'}${anytime ? ', anytime' : ''}${replaces ? ', replaces' : ''}${trouble ? `, block ${trouble}` : ''})`,
    {
      can: (model) => (anytime ? true : mayUsefullyAsk(model)),
      act: async (model, { taskId }) => {
        const requester = actors.get(studio.handle)
        const root = await rootOf(taskId)
        const input = {
          epoch: root.task.epoch,
          question: questionIn(model),
          consequence: 'Lo leggeranno i partecipanti.',
          side: 'client',
          ...(replaces && { replaces: latest(model)?.version }),
        }
        await attempt(async () => await requestDecision({ ...requester, board: failingBlock(requester.board, trouble) }, root, input))
      },
      expect: (model) => {
        expectRequest(model, { question: questionIn(model), replaces, trouble })
      },
    }
  )
}

const describeTrouble = (trouble) => {
  if (trouble === NO_TROUBLE) {
    return ''
  }
  return trouble.kind ? `, ${trouble.at} ${trouble.kind}` : `, ${trouble.change} while ${trouble.at}`
}

const targetOf = (model, { anytime, stranger }) => ({
  decision: anytime ? model.decisions.at(anytime.index % model.decisions.length) : latest(model),
  by: stranger ? otherOf(model.lead, contactNames) : model.lead,
})

const isTarget = (model, { anytime }, status) => (anytime ? model.decisions.length > 0 : latest(model)?.status === status)

const describeTarget = ({ anytime, stranger }) => `${anytime ? `any #${anytime.index}` : 'latest'}${stranger ? ', by another person' : ''}`

const answer = ({ choice, trouble, ...target }) =>
  command(`answer(${describeTarget(target)}, ${choice}${describeTrouble(trouble)})`, {
    can: (model) => isTarget(model, target, 'waiting'),
    act: async (model, real) => {
      const { decision, by } = targetOf(model, target)
      return await respond(
        model,
        real,
        { decision, by, trouble },
        async (actor) => await answerDecision(actor, decision.id, decision.version, choice, 'Solo la sezione 1')
      )
    },
    expect: (model) => expectAnswer(model, { ...targetOf(model, target), choice, trouble }),
  })

const deliver = ({ trouble, ...target }) =>
  command(`deliver(${describeTarget(target)}${describeTrouble(trouble)})`, {
    can: (model) => isTarget(model, target, 'answered'),
    act: async (model, real) => {
      const { decision, by } = targetOf(model, target)
      return await respond(model, real, { decision, by, trouble }, async (actor) => await deliverDecision(actor, decision.id))
    },
    expect: (model) => {
      const { decision, by } = targetOf(model, target)
      return expectDelivery(model, decision, by, trouble)
    },
  })

const seldom = (arbitrary, weight, fallback) => oneof({ weight: 10 - weight, arbitrary: constant(fallback) }, { weight, arbitrary })
const boardFault = record({ at: constantFrom('reply', 'unblock', 'unblock'), kind: constantFrom('refused', 'lost', 'lost') })
const changeWhileReading = record({
  at: constant('reading'),
  change: constantFrom('edit', 'suspendContact', 'replaceContact', 'withdraw', 'expire'),
})
const changeWhileDelivering = record({
  at: constantFrom('posting', 'rereading'),
  change: constantFrom('edit', 'reassign', 'cancelOnBoard', 'suspendContact', 'replaceContact', 'withdraw'),
})
const target = { anytime: seldom(record({ index: nat(9) }), 1, null), stranger: seldom(constant(true), 1, false) }

const requests = record({
  again: seldom(constant(true), 4, false),
  anytime: seldom(constant(true), 1, false),
  replaces: seldom(constant(false), 2, true),
  trouble: seldom(constantFrom('refused', 'lost'), 2, null),
}).map(request)
const answers = record({
  ...target,
  choice: constantFrom(...CHOICES),
  trouble: seldom(
    oneof(
      { weight: 5, arbitrary: boardFault },
      { weight: 1, arbitrary: changeWhileReading },
      { weight: 5, arbitrary: changeWhileDelivering }
    ),
    6,
    NO_TROUBLE
  ),
}).map(answer)
const deliveries = record({ ...target, trouble: seldom(oneof(boardFault, changeWhileDelivering), 4, NO_TROUBLE) }).map(deliver)

const sequences = commands(
  [
    oneof(
      { weight: 20, arbitrary: requests },
      { weight: 24, arbitrary: answers },
      { weight: 20, arbitrary: deliveries },
      { weight: 30, arbitrary: constant(claim) },
      { weight: 50, arbitrary: constant(blockWithoutAsking) },
      { weight: 10, arbitrary: constantFrom('edit', 'reassign', 'suspendContact', 'replaceContact', 'withdraw', 'expire').map(change) },
      { weight: 10, arbitrary: constant(change('reinstateContact')) },
      { weight: 1, arbitrary: constantFrom('cancel', 'cancelOnBoard').map(change) }
    ),
  ],
  { maxCommands: MAX_COMMANDS, size: 'max' }
)

let created = 0
const start = async () => {
  created += 1
  await Array.fromAsync(contacts, async ({ userId }) => {
    await reinstate(db, userId)
  })
  await appointLead(studio.userId, path, customer.userId)
  const goal = {
    clientId: `run-${created}`,
    text: 'Obiettivo 0',
    expected: 'Una bozza',
    project: '',
    due: '',
    to: studio.handle,
    files: [],
  }
  const url = await assignRequest(actors.get(author.handle), goal)
  const taskId = decodeURIComponent(url.split('/').at(-1))
  const { task } = await claimTask(actors.get(studio.handle), await rootOf(taskId), 300)
  const model = {
    state: 'claimed',
    epoch: 1,
    text: task.text,
    edits: 0,
    assignee: studio.handle,
    lead: customer.handle,
    suspended: new Set(),
    decisions: [],
    unblockAttempts: 0,
    reached: new Set(),
  }
  const real = { taskId, asked: new Map(), unblocked: new Set(), unblockAttempts: 0, stored: null }
  real.stored = await readStore(real)
  return { model, real }
}

const INTERESTING = [
  ...Object.keys(changes),
  'request refused',
  'same request repeated while preparing',
  'same request repeated while waiting',
  'open decision replaced',
  'block refused',
  'block lost',
  'waiting without a contact',
  'answer of the wrong person refused',
  'answer to a closed decision refused',
  'answer to a changed task refused',
  'late answer refused',
  'contact lost while answering',
  'reply refused',
  'reply lost',
  'delivered again after the reply',
  'answer withdrawn or contact lost while posting',
  'answer withdrawn or contact lost while rereading',
  'request for changes withdrawn or contact lost while posting',
  'task changed while posting',
  'task changed while rereading',
  'unblock refused',
  'unblock lost',
  'recovered after a lost unblock',
  'superseded on delivery',
  'answer to an earlier epoch not used',
  'delivery refused to a suspended contact',
  'delivery of a closed decision refused',
  'revision',
  'resumed on accept',
  'resumed on limit',
  'resumed in a later epoch',
]

test('any sequence of requests, answers, failures and changes keeps the rules of a decision', async (t) => {
  const runs = new Map(INTERESTING.map((name) => [name, 0]))
  await assertProperty(
    asyncProperty(sequences, async (sequence) => {
      const world = await start()
      await asyncModelRun(() => world, sequence)
      for (const name of world.model.reached) {
        runs.set(name, (runs.get(name) ?? 0) + 1)
      }
    }),
    { seed: SEED, numRuns: RUNS }
  )
  t.diagnostic(JSON.stringify(Object.fromEntries(runs)))
  assert.deepEqual(
    INTERESTING.filter((name) => runs.get(name) === 0),
    [],
    'states no sequence reached'
  )
})
