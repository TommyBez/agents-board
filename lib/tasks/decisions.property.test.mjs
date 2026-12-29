import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { BoardError } from '@vercel/board'
import { assert as assertProperty, asyncModelRun, asyncProperty, commands, constant, constantFrom, nat, oneof, record } from 'fast-check'

import { addClient, addColleague, createPilot } from '../testing/spaces.mjs'
import { expireDecision } from '../testing/time.mjs'
import { createMember, INTERNO, reinstate, sessionOf, suspend, testWorkspace } from '../testing/workspace.mjs'
import { DEFAULT_FIELDS, taskFields } from './labels.ts'

const SEED = 6
const RUNS = 200
const MAX_COMMANDS = 60

const { db, team } = await testWorkspace({ channels: ['prodotto'] })
const { appointLead } = await import('../spaces/manage.ts')
const { taskActor } = await import('./actor.ts')
const { profileActor, boardPrincipal } = await import('../board/connection.ts')
const { askForDecision, assignTask, cancelTask, claimTask, setFields, taskRootOf, unblockTask, withdrawRequest } =
  await import('./commands.ts')
const { createTask } = await import('./creation.ts')
const { answerDecision, deliverDecision } = await import('./decision-answer.ts')
const { decisionHistory } = await import('./decisions.ts')
const { taskAssignee } = await import('./permissions.ts')

const REFUSALS = new Set(['BoardError', 'SpaceError', 'TaskRefusalError'])
const CHOICES = ['accept', 'limit', 'revise']
const OPEN = new Set(['preparing', 'waiting', 'answered'])
const SETTLED = new Set(['answered', 'resumed', 'withdrawn'])
const NO_TROUBLE = { at: 'never' }
const ORIGINS = ['assigned', 'taken from the pool']
const isOpen = ({ status }) => OPEN.has(status)

const person = async (handle, options) => ({ userId: await createMember(db, handle, options), handle })

const withActors = async (place) => {
  const { space, channel, author, requester, manager, colleague, contacts } = place
  const people = new Map([author, requester, manager, colleague, ...contacts].map((one) => [one.handle, one]))
  const actors = new Map(
    await Array.fromAsync(people.values(), async (one) => [one.handle, taskActor(await sessionOf(one, space.path), channel)])
  )
  return { ...place, actors }
}

const inInterno = async () => {
  const manager = await person('giulia', { manager: true })
  const colleague = await person('marta')
  return await withActors({
    space: INTERNO,
    channel: 'prodotto',
    side: 'team',
    author: await person('bruno'),
    requester: await person('luca'),
    manager,
    colleague,
    contacts: [manager],
    outsider: colleague.handle,
  })
}

const inAClientSpace = async () => {
  const { studio, space, customer, path } = await createPilot(db, 'Aurora', 'capo', 'anna')
  const substitute = await addClient(db, space, 'elena')
  return await withActors({
    space,
    channel: path,
    side: 'client',
    author: await addClient(db, space, 'dario'),
    requester: await addColleague(db, space, 'nico'),
    manager: studio,
    colleague: await addColleague(db, space, 'olga'),
    contacts: [customer, substitute],
    outsider: substitute.handle,
  })
}

const otherOf = (handle, pair) => pair.find((name) => name !== handle)
const namesOf = (people) => people.map(({ handle }) => handle)
const nextAssignee = ({ assignee, place }) => otherOf(assignee, namesOf([place.requester, place.colleague]))
const nextLead = ({ lead, place }) => otherOf(lead, namesOf(place.contacts))
const leadIn = ({ lead, place }) => place.contacts.find(({ handle }) => handle === lead)
const actorOf = ({ place }, role) => place.actors.get(place[role].handle)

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
const asAsked = (model, decision) =>
  decision.text === model.text && decision.assignee === model.assignee && decision.project === model.project
const isBlockedOn = (model, decision) => model.state === 'blocked' && decision.epoch === model.epoch && asAsked(model, decision)

const isFrozen = ({ state, decisions }) =>
  state === 'blocked' && decisions.some((decision) => isOpen(decision) && !(decision.status === 'waiting' && decision.expired))

const closeOpen = (model, status) => {
  for (const decision of model.decisions.filter(isOpen)) {
    decision.status = status
  }
}

const withdrawAs = async (model, real, role) => {
  const root = await rootOf(real.taskId)
  real.withdrew = true
  await withdrawRequest(actorOf(model, role), root, root.task.epoch)
}

const expectWithdrawal = (model, { role, trouble }) => {
  const { reached, place, suspended } = model
  if (model.state !== 'blocked') {
    reached.add('withdrawal of a task that is not stopped refused')
    return 'refused'
  }
  if (role === 'colleague' || suspended.has(place[role].handle)) {
    reached.add('withdrawal by another person refused')
    return 'refused'
  }
  model.unblockAttempts += 1
  if (trouble) {
    reached.add(`withdrawal ${trouble}`)
  }
  if (trouble === 'refused') {
    return 'refused'
  }
  model.state = 'ready'
  if (trouble === 'lost') {
    return 'refused'
  }
  reached.add(`withdrawn by the ${role} while ${latest(model).status}`)
  closeOpen(model, 'withdrawn')
  return 'done'
}

const changes = {
  editOnBoard: {
    can: (model) => model.state !== 'canceled',
    act: async (model, { taskId }) => {
      const { revision } = await rootOf(taskId)
      await team.as(model.place.author.handle).edit(taskId, `Obiettivo ${model.edits + 1}`, { revision })
    },
    expect: (model) => {
      model.edits += 1
      model.text = `Obiettivo ${model.edits}`
    },
  },
  reassignOnBoard: {
    can: (model) => model.state === 'ready' || model.state === 'blocked',
    act: async (model, { taskId }) => {
      const assigned = nextAssignee(model)
      await team.tasks.assign(taskId, assigned === null ? null : profileActor(await boardPrincipal(team), assigned))
    },
    expect: (model) => {
      model.assignee = nextAssignee(model)
    },
  },
  cancel: {
    can: (model) => model.state !== 'canceled',
    act: async (model, { taskId }) => {
      await cancelTask(actorOf(model, 'author'), await rootOf(taskId), 'Non serve più')
    },
    expect: (model) => {
      model.state = 'canceled'
      closeOpen(model, 'superseded')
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
      await suspend(db, leadIn(model).userId)
    },
    expect: (model) => {
      model.suspended.add(model.lead)
    },
  },
  reinstateContact: {
    can: (model) => model.suspended.has(model.lead),
    act: async (model) => {
      await reinstate(db, leadIn(model).userId)
    },
    expect: (model) => {
      model.suspended.delete(model.lead)
    },
  },
  replaceContact: {
    can: ({ place }) => place.contacts.length > 1,
    act: async ({ place, lead }) => {
      const next = place.contacts.find(({ handle }) => handle !== lead)
      await appointLead(place.manager.userId, place.space.path, next.userId)
    },
    expect: (model) => {
      model.lead = nextLead(model)
      closeOpen(model, 'superseded')
    },
  },
  withdraw: {
    can: (model) => model.state === 'blocked',
    act: async (model, real) => {
      await withdrawAs(model, real, 'requester')
    },
    expect: (model) => {
      expectWithdrawal(model, { role: 'requester' })
    },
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
  const thread = mock.method(team, 'thread', async (...args) => {
    if (real.posted) {
      await interrupt('rereading')
    }
    const found = await readThread(...args)
    await interrupt('reading')
    return found
  })
  const reply = async (...args) => {
    const message = await withTrouble(trouble.at === 'reply' ? trouble.kind : null, async () => await board.reply(...args))
    await interrupt('posting')
    real.posted = true
    return message
  }
  const restore = () => {
    thread.mock.restore()
  }
  return { board: { ...board, reply }, restore }
}

const watchingUnblock = async (real, decision, trouble, work) => {
  const unblockTaskOnBoard = team.tasks.unblock
  const unblock = mock.method(team.tasks, 'unblock', async (...args) => {
    real.unblockAttempts += 1
    return await withTrouble(trouble, async () => {
      const task = await unblockTaskOnBoard(...args)
      real.unblocked.add(decision?.id)
      return task
    })
  })
  try {
    return await attempt(work)
  } finally {
    unblock.mock.restore()
  }
}

const respond = async (model, real, { decision, by, trouble }, work) => {
  const actor = model.place.actors.get(by)
  Object.assign(real, { armed: true, posted: false, delivering: decision.id })
  const { board, restore } = boardWithTrouble(actor.board, model, real, trouble)
  const unblockTrouble = trouble.at === 'unblock' ? trouble.kind : null
  try {
    return await watchingUnblock(real, decision, unblockTrouble, async () => await work({ ...actor, board }))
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
    return decision.status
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
  const recovered = decision.receipt && decision.choice !== 'revise' && movedOn && asAsked(model, decision)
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
  if (trouble.at === 'posting') {
    applyChange(model, trouble.change)
  }
  if (decision.status === 'answered' && inCharge(model, decision)) {
    decision.receipt = true
  }
  if (trouble.at === 'rereading' && decision.choice !== 'revise') {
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
  const replaceable = replaces && last && !SETTLED.has(last.status)
  return model.state === 'claimed' || (model.state === 'blocked' && replaceable)
}

const expectRequest = (model, { question, replaces, trouble }) => {
  const { reached } = model
  if (contactNow(model) === null) {
    reached.add('question to a side without a contact refused')
    return
  }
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
      project: model.project,
      decider: contactNow(model),
      status: 'preparing',
      choice: null,
      expired: false,
      replies: 0,
      receipt: false,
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
}

const countReplies = (thread, { version }) => thread.replies.filter(({ text }) => text.startsWith(`Decisione v${version} · `)).length

const readStore = async ({ taskId, place }) => {
  const [rows, thread] = await Promise.all([decisionHistory(db, place.space.id, taskId), team.thread(taskId)])
  const { message } = thread
  const decisions = rows.toReversed()
  return {
    task: {
      state: message.task.state,
      epoch: message.task.epoch,
      text: message.text,
      assignee: taskAssignee(message),
      project: taskFields(message.labels).project,
    },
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
  if (before.task.state === 'blocked' && after.task.state === 'ready' && !real.withdrew) {
    const row = after.decisions.find(({ id }) => id === real.delivering)
    assert.ok(row, 'unblocked without an answer or a withdrawal')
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
  const { state, epoch, text, assignee, project } = model
  assert.deepEqual(after.task, { state, epoch, text, assignee, project })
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
  real.withdrew = false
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
  can: ({ state, assignee, place }) => state === 'ready' && assignee !== place.colleague.handle,
  act: async (model, { taskId }) => {
    await claimTask(actorOf(model, 'requester'), await rootOf(taskId), 300)
  },
  expect: (model) => {
    model.state = 'claimed'
    model.epoch += 1
  },
})

const refusedWhileStopped = (label, unblock) =>
  command(label, {
    can: (model) => model.state === 'blocked',
    act: async (model, { taskId }) => await attempt(async () => await unblock(model, await rootOf(taskId))),
    expect: (model) => {
      model.reached.add(label)
      return 'refused'
    },
  })

const unblockOtherwise = refusedWhileStopped('unblockOtherwise', async (model, root) => {
  await unblockTask(actorOf(model, 'manager'), root)
})

const answerAndUnblock = refusedWhileStopped('answerAndUnblock', async (model, root) => {
  const answer = { id: `answer-${root.id}`, text: 'Sì, procedi' }
  await unblockTask(actorOf(model, 'author'), root, { epoch: root.task.epoch, answer })
})

const inTBoard = (label, { can, act, expect }) =>
  command(label, {
    can,
    act: async (model, { taskId }) =>
      await attempt(async () => {
        await act(model, await rootOf(taskId))
        return 'done'
      }),
    expect: (model) => {
      if (isFrozen(model)) {
        model.reached.add(`${label} refused while the proposal is evaluated`)
        return 'refused'
      }
      model.reached.add(label)
      expect(model)
      return 'done'
    },
  })

const editInTBoard = inTBoard('editInTBoard', {
  can: (model) => model.state !== 'canceled',
  act: async (model, root) => {
    const project = `Progetto ${model.edits + 1}`
    await setFields(actorOf(model, 'author'), root, { ...DEFAULT_FIELDS, project }, taskFields(root.labels))
  },
  expect: (model) => {
    model.edits += 1
    model.project = `Progetto ${model.edits}`
  },
})

const reassignInTBoard = inTBoard('reassignInTBoard', {
  can: (model) => model.state === 'ready' || model.state === 'blocked',
  act: async (model, root) => {
    await assignTask(actorOf(model, 'author'), root, nextAssignee(model))
  },
  expect: (model) => {
    model.assignee = nextAssignee(model)
  },
})

const withdrawal = ({ role, trouble }) =>
  command(`withdraw(${role}${trouble ? `, unblock ${trouble}` : ''})`, {
    can: (model) => model.state !== 'canceled' && model.decisions.length > 0,
    act: async (model, real) =>
      await watchingUnblock(real, latest(model), trouble, async () => {
        await withdrawAs(model, real, role)
        return 'done'
      }),
    expect: (model) => expectWithdrawal(model, { role, trouble }),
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
        const requester = actorOf(model, 'requester')
        const root = await rootOf(taskId)
        const input = {
          epoch: root.task.epoch,
          question: questionIn(model),
          consequence: 'Lo leggeranno i partecipanti.',
          side: model.place.side,
          ...(replaces && { replaces: latest(model)?.version }),
        }
        await attempt(async () => await askForDecision({ ...requester, board: failingBlock(requester.board, trouble) }, root, input))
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
  by: stranger ? (nextLead(model) ?? model.place.outsider) : model.lead,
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
const boardFault = record({ at: constantFrom('reply', 'unblock'), kind: constantFrom('refused', 'lost') })
const changeWhileReading = record({
  at: constant('reading'),
  change: constantFrom('editOnBoard', 'suspendContact', 'replaceContact', 'withdraw', 'expire'),
})
const changeWhileDelivering = record({
  at: constantFrom('posting', 'rereading'),
  change: constantFrom('editOnBoard', 'reassignOnBoard', 'cancelOnBoard', 'suspendContact', 'replaceContact', 'withdraw'),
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

const withdrawals = record({
  role: oneof(
    { weight: 2, arbitrary: constant('requester') },
    { weight: 1, arbitrary: constant('manager') },
    { weight: 1, arbitrary: constant('colleague') }
  ),
  trouble: seldom(constantFrom('refused', 'lost'), 3, null),
}).map(withdrawal)

const sequences = commands(
  [
    oneof(
      { weight: 20, arbitrary: requests },
      { weight: 24, arbitrary: answers },
      { weight: 20, arbitrary: deliveries },
      { weight: 30, arbitrary: constant(claim) },
      { weight: 10, arbitrary: withdrawals },
      { weight: 6, arbitrary: constantFrom(unblockOtherwise, answerAndUnblock) },
      { weight: 8, arbitrary: constantFrom(editInTBoard, reassignInTBoard) },
      { weight: 8, arbitrary: constantFrom('editOnBoard', 'reassignOnBoard', 'suspendContact', 'replaceContact', 'expire').map(change) },
      { weight: 10, arbitrary: constant(change('reinstateContact')) },
      { weight: 1, arbitrary: constantFrom('cancel', 'cancelOnBoard').map(change) }
    ),
  ],
  { maxCommands: MAX_COMMANDS, size: 'max' }
)

let created = 0
const start = async (place, origin) => {
  created += 1
  const { author, channel, contacts, manager, requester, space } = place
  await Array.fromAsync(contacts, async ({ userId }) => {
    await reinstate(db, userId)
  })
  if (contacts.length > 1) {
    await appointLead(manager.userId, space.path, contacts[0].userId)
  }
  const goal = {
    id: `run-${created}`,
    text: 'Obiettivo 0',
    needs: [],
    assignee: origin === 'assigned' ? requester.handle : null,
    labels: {},
    attachments: () => {},
    noSync: true,
  }
  const {
    task: { id: taskId },
  } = await createTask(place.actors.get(author.handle), channel, goal)
  const { task } = await claimTask(place.actors.get(requester.handle), await rootOf(taskId), 300)
  const model = {
    place,
    state: 'claimed',
    epoch: 1,
    text: task.text,
    edits: 0,
    assignee: goal.assignee,
    project: '',
    lead: contacts[0].handle,
    suspended: new Set(),
    decisions: [],
    unblockAttempts: 0,
    reached: new Set([origin]),
  }
  const real = { place, taskId, asked: new Map(), unblocked: new Set(), unblockAttempts: 0, withdrew: false, stored: null }
  real.stored = await readStore(real)
  return { model, real }
}

const INTERESTING = [
  ...ORIGINS,
  ...Object.keys(changes).filter((name) => name !== 'withdraw'),
  'request refused',
  'same request repeated while preparing',
  'same request repeated while waiting',
  'open decision replaced',
  'block refused',
  'block lost',
  'question to a side without a contact refused',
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
  'delivery refused to a suspended contact',
  'delivery of a closed decision refused',
  'revision',
  'resumed on accept',
  'resumed on limit',
  'resumed in a later epoch',
  'unblockOtherwise',
  'answerAndUnblock',
  'editInTBoard',
  'editInTBoard refused while the proposal is evaluated',
  'reassignInTBoard',
  'reassignInTBoard refused while the proposal is evaluated',
  'withdrawal refused',
  'withdrawal lost',
  'withdrawal by another person refused',
  'withdrawal of a task that is not stopped refused',
  'withdrawn by the requester while waiting',
  'withdrawn by the requester while answered',
  'withdrawn by the requester while revision',
  'withdrawn by the requester while superseded',
  'withdrawn by the manager while waiting',
]

const holdsIn = (where, place, interesting) => {
  test(`any sequence of requests, answers, withdrawals, failures and changes keeps the rules of a decision, in ${where}`, async (t) => {
    const runs = new Map(interesting.map((name) => [name, 0]))
    await assertProperty(
      asyncProperty(constantFrom(...ORIGINS), sequences, async (origin, sequence) => {
        const world = await start(place, origin)
        await asyncModelRun(() => world, sequence)
        for (const name of world.model.reached) {
          runs.set(name, (runs.get(name) ?? 0) + 1)
        }
      }),
      { seed: SEED, numRuns: RUNS }
    )
    t.diagnostic(JSON.stringify(Object.fromEntries(runs)))
    assert.deepEqual(
      interesting.filter((name) => runs.get(name) === 0),
      [],
      'states no sequence reached'
    )
  })
}

holdsIn('a client space', await inAClientSpace(), INTERESTING)
holdsIn(
  'Interno',
  await inInterno(),
  INTERESTING.filter((name) => name !== 'replaceContact')
)
