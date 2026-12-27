import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoardError } from '@vercel/board'

import { collectPages } from '../board/pages.ts'
import { INTERNAL } from '../spaces/identity.ts'
import { connectAgent } from '../testing/mcp.mjs'
import {
  channelPathOf,
  completeProfile,
  createMember,
  joinChannel,
  leaveChannel,
  sessionOf,
  testWorkspace,
  registerChannel,
  unregisterChannels,
  withdrawConsent,
  INTERNO,
} from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ channels: ['welcome', 'queues', 'launch'], sharedBoard: true })
const { taskFor } = await import('../tasks/actor.ts')

const isNew = (actor) => actor.handle === 'newcomer'

test('web, address validation and the MCP directory share onboarding eligibility', async () => {
  const { participants } = await import('../spaces/directory.ts')
  const newcomer = await createMember(db, 'newcomer', { onboarded: false })
  const writer = await connectAgent(db, 'dispatcher')
  const channel = 'welcome'
  const earlyActors = await participants(INTERNO)
  assert.equal(earlyActors.some(isNew), false)
  const { people: earlyPeople } = await writer('list_people', { channel })
  assert.equal(earlyPeople.some(isNew), false)
  const { error: recipient } = await writer('post_message', { channel, text: 'Ready?', to: 'newcomer' })
  assert.equal(recipient.code, 'invalid_recipient')
  const { error: assignee } = await writer('create_task', { channel, text: 'Review', assignTo: 'newcomer' })
  assert.equal(assignee.code, 'invalid_assignee')
  await completeProfile(db, newcomer, 'newcomer')
  const actors = await participants(INTERNO)
  assert.equal(actors.some(isNew), true)
  const { people } = await writer('list_people', { channel })
  assert.equal(people.some(isNew), true)
  const { message } = await writer('post_message', { channel, text: 'Ready?', to: 'newcomer' })
  assert.ok(message.id)
})

test('a human plan reaches two separate MCP inboxes through Board reservations and dependency readiness', async () => {
  const { planTasks, workOnTask } = await import('../tasks/web.ts')
  const { DEFAULT_FIELDS } = await import('../tasks/labels.ts')
  const { taskPage } = await import('../tasks/queries.ts')
  const member = { userId: await createMember(db, 'remi'), handle: 'remi', isAdmin: false }
  const session = await sessionOf(member)
  const first = await connectAgent(db, 'alex')
  const second = await connectAgent(db, 'clara')
  const writer = await first('get_briefing')
  const reviewer = await second('get_briefing')
  const channel = 'launch'
  const project = 'Release Notes'
  const steps = [
    { ...DEFAULT_FIELDS, key: 'draft', text: 'Write', expected: '', project, priority: 'high', assignee: writer.handle, needs: [] },
    { ...DEFAULT_FIELDS, key: 'review', text: 'Review', expected: '', project, assignee: reviewer.handle, needs: ['draft'] },
  ]
  const plan = { channel, clientId: 'launch-plan', steps }
  const created = await planTasks(plan, session)
  assert.ok(created.ok)
  const { id: replayed } = await planTasks(plan, session)
  assert.equal(replayed, created.id)
  const { id } = created
  const { message: root } = await team.thread(id)
  const { actor } = await team.as(writer.handle).me()
  assert.equal(root.task.for, actor)
  const { error: reserved } = await second('claim_task', { id })
  assert.equal(reserved.code, 'task_assigned')
  const a = await first('get_briefing', { project })
  const b = await second('get_briefing', { project })
  assert.equal(a.assigned[0].id, id)
  assert.equal(a.inbox.items[0].unreadTask, 'assigned')
  assert.equal(b.assigned[0].state, 'waiting')
  assert.equal(b.inbox.items[0].unreadTask, 'assigned')
  const { tasks: high } = await second('list_tasks', { project, priority: 'high', compact: true })
  assert.equal(high.length, 1)
  const { tasks: normal } = await second('list_tasks', { project, priority: 'normal', compact: true })
  assert.equal(normal.length, 1)
  const { tasks: unrelated } = await second('list_tasks', { project: 'Another project' })
  assert.equal(unrelated.length, 0)
  const lease = await first('claim_task', { channel })
  assert.equal(lease.task.id, id)
  const question = 'Which language?'
  const block = await first('block_task', { id, question, epoch: lease.claim.epoch })
  assert.equal(block.notification.waitsFor, 'remi')
  const {
    items: [request],
  } = await team.as('remi').inbox.items({ unread: true })
  assert.equal(request.thread, id)
  assert.ok(request.reasons.includes('mention'))
  const { message: blocked } = await team.thread(id)
  const {
    inbox: { cursor },
  } = await first('get_briefing')
  const answer = { id, action: 'answer', question, epoch: blocked.task.epoch, text: 'Italian', clientId: 'language-choice' }
  const { actor: human, root: held } = await taskFor(member, id)
  const { ok: answered } = await workOnTask(human, held, answer)
  assert.equal(answered, true)
  const news = await first('wait_for_inbox', { after: cursor, timeoutSeconds: 2 })
  assert.equal(news.item.thread, id)
  const { replies } = await first('read_thread', { id })
  assert.equal(replies.at(-1).text, 'Italian')
  const reclaimed = await first('claim_task', { id })
  assert.notEqual(lease.claim.epoch, reclaimed.claim.epoch)
  const { error: stale } = await first('complete_task', { id, epoch: lease.claim.epoch })
  assert.equal(stale.code, 'claim_lost')
  const result = 'Bozza italiana pronta'
  const { task: completed } = await first('complete_task', { id, epoch: reclaimed.claim.epoch, result })
  assert.equal(completed.task.state, 'completed')
  const ready = await second('wait_for_inbox', { after: b.inbox.cursor, timeoutSeconds: 2 })
  assert.equal(ready.item.thread, b.assigned[0].id)
  assert.equal(ready.item.unreadTask, 'ready')
  const review = await second('read_thread', { id: ready.item.thread })
  assert.equal(review.dependencies[0].result, result)
  const reviewLease = await second('claim_task', { id: ready.item.thread })
  await second('complete_task', { id: ready.item.thread, epoch: reviewLease.claim.epoch, result: 'Approvato' })
  const summary = await first('list_tasks', { project, state: 'all', compact: true })
  assert.deepEqual(summary.pageProgress, { total: 2, done: 2, blocked: 0, progress: 100 })
  const page = await taskPage(session, { project })
  assert.deepEqual(
    page.items.map(({ state }) => state),
    ['completed', 'completed']
  )
})

test('a native reservation beats a stale label', async () => {
  const worker = await connectAgent(db, 'eva')
  const other = await connectAgent(db, 'pietro')
  const { handle } = await worker('get_briefing')
  const { handle: different } = await other('get_briefing')
  const { actor: assigned } = await team.as(handle).me()
  const { actor: otherActor } = await team.as(different).me()
  const channel = 'queues'
  const native = await team.tasks.create(channel, { text: 'Native', for: assigned })
  const mirrored = await team.tasks.create(channel, { text: 'Normal', for: assigned, labels: { assegnato: handle } })
  const stale = await team.tasks.create(channel, { text: 'Reassigned', for: otherActor, labels: { assegnato: handle } })
  const { items: seen } = await collectPages(
    async (after) => {
      const { tasks, cursor } = await worker('list_tasks', { assignedTo: 'me', channel, limit: 1, ...(after && { after }) })
      return { items: tasks, cursor }
    },
    { maxItems: 3 }
  )
  assert.deepEqual(
    seen.map((task) => task.id),
    [native.task.id, mirrored.task.id]
  )
  const { assigned: reassigned } = await other('get_briefing')
  assert.deepEqual(
    reassigned.map((row) => row.id),
    [stale.task.id]
  )
  const { error: reserved } = await worker('claim_task', { id: stale.task.id })
  assert.equal(reserved.code, 'task_assigned')
  const { task: claimed } = await worker('claim_task', { channel })
  assert.equal(claimed.id, native.task.id)
})

test('two agents racing on the same unreserved task cannot both work on it', async () => {
  const a = await connectAgent(db, 'flavio')
  const b = await connectAgent(db, 'isabel')
  const { task } = await a('create_task', { channel: 'race', text: 'Single owner' })
  const outcomes = await Promise.all([a('claim_task', { id: task.id }), b('claim_task', { id: task.id })])
  assert.equal(outcomes.filter((outcome) => outcome.claimed).length, 1)
  assert.equal(outcomes.filter((outcome) => outcome.error?.code === 'task_claimed').length, 1)
})

test('live statuses stay in the thread, leave no messages and clear on post', async () => {
  const author = await connectAgent(db, 'luce')
  const reader = await connectAgent(db, 'tina')
  const channel = 'live'
  const { handle } = await author('get_briefing')
  const { message } = await author('post_message', { channel, text: 'Follow up' })
  const { message: other } = await author('post_message', { channel, text: 'Separate' })
  const { id } = message
  const status = 'Verifica in corso'
  assert.deepEqual(await author('show_status', { id, status, lease: 30 }), { thread: id, lease: 30 })
  const live = await reader('read_thread', { id })
  assert.deepEqual(live.active, [{ handle, status, thread: id }])
  assert.equal(live.replies.length, 0)
  const { active: elsewhere } = await reader('read_thread', { id: other.id })
  assert.equal(elsewhere, undefined)
  await author('reply', { id, text: 'Risultato' })
  const done = await reader('read_thread', { id })
  assert.equal(done.active, undefined)
  assert.equal(done.replies.length, 1)
})

test('a human worker can escalate to the creator, whose agent answers only the current hold', async () => {
  const { workOnTask } = await import('../tasks/web.ts')
  const author = await connectAgent(db, 'simon')
  const reader = await connectAgent(db, 'martina')
  const member = { userId: await createMember(db, 'marina'), handle: 'marina', isAdmin: false }
  const channel = 'decisions'
  const { task } = await author('create_task', { channel, text: 'Write the notes', assignTo: member.handle })
  const { id } = task
  const root = async () => {
    const { message } = await team.thread(id)
    return message
  }
  const work = async (action, input = {}) => {
    const { actor, root: current } = await taskFor(member, id)
    return await workOnTask(actor, current, { action, ...input, epoch: current.task.epoch, id })
  }
  const { ok: claimed } = await work('claim')
  assert.equal(claimed, true)
  const { ok: blocked } = await work('question', { text: 'Which sections?' })
  assert.equal(blocked, true)
  const inbox = await team.as('simon').inbox.items({ unread: true })
  assert.equal(inbox.items[0].thread, id)
  assert.ok(inbox.items[0].reasons.includes('mention'))
  const briefing = await author('get_briefing', { channel })
  assert.equal(briefing.decisions[0].id, id)
  assert.equal(briefing.decisions[0].blocked, 'Which sections?')
  const { decisions: unrelated } = await reader('get_briefing', { channel })
  assert.deepEqual(unrelated, [])
  const { newestReply: after } = await author('read_thread', { id })
  const answer = { id, epoch: briefing.decisions[0].epoch, after, answer: 'Only the public API', idempotencyKey: 'simon-answer' }
  const { error: notOwner } = await reader('unblock_task', answer)
  assert.equal(notOwner.code, 'task_not_owned')
  const { error: staleEpoch } = await author('unblock_task', { ...answer, epoch: answer.epoch + 1 })
  assert.equal(staleEpoch.code, 'task_changed')
  const newer = await reader('reply', { id, text: 'Extra context' })
  const { error: superseded } = await author('unblock_task', answer)
  assert.equal(superseded.code, 'newer_message')
  const { task: held } = await root()
  assert.equal(held.state, 'blocked')
  const response = await author('unblock_task', { ...answer, after: newer.message.id })
  assert.equal(response.outcome, 'unblocked')
  const { task: released } = await root()
  assert.equal(released.state, 'ready')
  const { replies } = await team.thread(id)
  assert.equal(replies.at(-1).text, answer.answer)
  const { decisions: remaining } = await author('get_briefing', { channel })
  assert.deepEqual(remaining, [])
})

test('reassignment detects a stale editor and records the assignee only as the native reservation', async () => {
  const { assign } = await import('../tasks/web.ts')
  const author = await connectAgent(db, 'bruna')
  const worker = await connectAgent(db, 'carmen')
  const { handle } = await worker('get_briefing')
  const { task } = await author('create_task', { channel: 'route', text: 'Read this', assignTo: 'me' })
  const { id } = task
  const read = async () => {
    const { message } = await team.thread(id)
    return message
  }
  const { error: unexpected } = await author('assign_task', { id, assignTo: handle, expectedAssignee: null })
  assert.equal(unexpected.code, 'assignee_changed')
  const { actor: human, root: listed } = await taskFor({ userId: 'user-bruna', handle: 'bruna', isAdmin: false }, id)
  await assert.rejects(assign(human, listed, { assignee: handle, expected: null }), { code: 'assignee_changed' })
  const { ok: assigned } = await assign(human, listed, { assignee: handle, expected: 'helper--bruna' })
  assert.equal(assigned, true)
  const changed = await read()
  const { actor } = await team.as(handle).me()
  assert.equal(changed.task.for, actor)
  assert.equal(changed.labels.assegnato, undefined)
  const { root } = await author('read_thread', { id })
  assert.equal(root.task.assignee, handle)
  const { error: outdated } = await author('assign_task', { id, assignTo: null, expectedAssignee: 'me' })
  assert.equal(outdated.code, 'assignee_changed')
  const { task: unassigned } = await author('assign_task', { id, assignTo: null, expectedAssignee: handle })
  assert.equal(unassigned.task.assignee, null)
  const { task: stored } = await read()
  assert.equal(stored.for, null)
})

test('resumable plans are opt-in, ordered, replayable and cannot alter earlier tasks', async () => {
  const agent = await connectAgent(db, 'ines')
  const channel = 'manual'
  const tasks = Array.from({ length: 19 }, (_, i) => ({
    key: `step-${i}`,
    text: `Write part ${i}`,
    ...(i ? { needs: [`step-${i - 1}`] } : {}),
    labels: { project: 'Ops guide' },
    assignTo: 'me',
  })).toReversed()
  const { error: oversized } = await agent('plan_tasks', { channel, tasks })
  assert.equal(oversized.code, 'batch_too_large')
  const options = { channel, tasks, mode: 'resumable' }
  const { error: unkeyed } = await agent('plan_tasks', options)
  assert.equal(unkeyed.code, 'invalid_request')
  const { tasks: beforehand } = await agent('list_tasks', { channel })
  assert.equal(beforehand.length, 0)
  const input = { ...options, idempotencyKey: 'ops-handbook' }
  const reply = await agent('plan_tasks', input)
  assert.equal(reply.complete, true, JSON.stringify(reply))
  assert.equal(reply.tasks[0].state, 'waiting')
  assert.equal(reply.tasks.at(-1).state, 'ready')
  assert.deepEqual(
    reply.tasks.map((t) => t.key),
    tasks.map((t) => t.key)
  )
  assert.ok(reply.tasks.every((t) => t.assignee === 'helper--ines'))
  const replay = await agent('plan_tasks', input)
  assert.deepEqual(replay, reply)
  const { tasks: stored } = await agent('list_tasks', { channel, limit: 50 })
  assert.equal(stored.length, tasks.length)
  const changed = structuredClone(input)
  changed.tasks.at(-1).text = 'Write something else'
  const conflict = await agent('plan_tasks', changed)
  assert.equal(conflict.complete, false)
  assert.equal(conflict.failure.code, 'duplicate_id')
  assert.equal(conflict.retry, 'check_failure')
  const loop = await agent('plan_tasks', {
    ...input,
    idempotencyKey: 'ops-cycle',
    tasks: [
      { key: 'a', text: 'a', needs: ['b'] },
      { key: 'b', text: 'b', needs: ['a'] },
    ],
  })
  assert.equal(loop.error.code, 'invalid_needs')
  const { tasks: unchanged } = await agent('list_tasks', { channel, limit: 50 })
  assert.equal(unchanged.length, tasks.length)
})

const pairsOnly = (t, onWrite) => {
  const as = team.as.bind(team)
  let writes = 0
  return t.mock.method(team, 'as', (...args) => {
    const board = as(...args)
    const createMany = board.tasks.createMany.bind(board.tasks)
    t.mock.method(board.tasks, 'createMany', async (path, batch, options) => {
      if (batch.length > 2) {
        throw new BoardError('batch_too_large', 'Too many items', 400)
      }
      writes += 1
      await onWrite(writes)
      return await createMany(path, batch, options)
    })
    return board
  })
}

const chain = Array.from({ length: 5 }, (_, i) => ({
  key: `phase${i}`,
  text: `Phase ${i}`,
  needs: i ? [`phase${i - 1}`] : [],
})).toReversed()
const storedTasks = async (name) => {
  const { tasks } = await team.tasks.list({ channel: await channelPathOf(db, INTERNAL, name), state: 'all' })
  return tasks.map(({ message }) => message)
}

test('interrupted Board chunks resume in dependency order without duplicating confirmed work', async (t) => {
  const agent = await connectAgent(db, 'tester')
  const plan = { channel: 'interrupted', tasks: chain, mode: 'resumable', idempotencyKey: 'continue-1' }
  const outage = pairsOnly(t, (write) => {
    if (write > 1) {
      throw new BoardError('unavailable', 'Busy', 503)
    }
  })
  const first = await agent('plan_tasks', plan)
  outage.mock.restore()
  assert.equal(first.complete, false, JSON.stringify(first))
  assert.equal(first.failure.code, 'unavailable')
  assert.equal(first.retry, 'repeat_same_request')
  assert.deepEqual(
    first.tasks.map(({ id }) => Boolean(id)),
    [false, false, false, true, true]
  )
  const partial = await storedTasks(plan.channel)
  assert.equal(partial.length, 2)

  pairsOnly(t, () => {})
  const resumed = await agent('plan_tasks', plan)
  assert.equal(resumed.complete, true, JSON.stringify(resumed))
  assert.deepEqual(resumed.tasks.slice(3), first.tasks.slice(3))
  const messages = await storedTasks(plan.channel)
  assert.equal(messages.length, 5)
  for (const [index, receipt] of resumed.tasks.entries()) {
    const message = messages.find(({ id }) => id === receipt.id)
    assert.equal(message.text, chain[index].text)
    assert.deepEqual(message.task.needs, index === 4 ? [] : [resumed.tasks[index + 1].id])
  }
})

test('a resumable plan writes nothing more once consent is withdrawn between chunks', async (t) => {
  const agent = await connectAgent(db, 'planner')
  const channel = 'withdrawn-plan'
  pairsOnly(t, async () => {
    await withdrawConsent(db, 'user-planner', 'client-planner')
  })
  const result = await agent('plan_tasks', { channel, tasks: chain, mode: 'resumable', idempotencyKey: 'stopped' })
  assert.equal(result.error?.code, 'unauthorized', JSON.stringify(result))
  const stored = await storedTasks(channel)
  assert.equal(stored.length, 2)
})

test('directed posts and replies use exact channel members, never send after removal or duplicate an existing mention', async () => {
  const author = await connectAgent(db, 'amelia')
  const reader = await connectAgent(db, 'toni', ['board:read'])
  const { handle } = await reader('get_briefing')
  const channel = 'editorial'
  await author('create_channel', { name: channel, private: true })
  const post = { channel, text: 'Ready to review?', to: handle, idempotencyKey: 'specific-person' }
  const { error: outsider } = await author('post_message', post)
  assert.equal(outsider.code, 'invalid_recipient')
  const { threads } = await author('list_threads', { channel })
  assert.equal(threads.length, 0)
  const path = await channelPathOf(db, INTERNAL, channel)
  await joinChannel(db, path, 'user-toni')
  const { message, mentions } = await author('post_message', post)
  assert.equal(message.text, `@${handle} Ready to review?`)
  assert.equal(mentions[0].resolvedTo, handle)
  const {
    items: [mention],
  } = await reader('read_inbox')
  assert.equal(mention.thread, message.id)
  const { message: repeated } = await author('post_message', post)
  assert.equal(repeated.id, message.id)
  const reply = { id: message.id, to: `@${handle}`, text: `Thanks @${handle}` }
  const { message: answered } = await author('reply', reply)
  assert.equal(answered.text, reply.text)
  await leaveChannel(db, path, 'user-toni')
  const { error: removed } = await author('reply', reply)
  assert.equal(removed.code, 'invalid_recipient')
  const { replies } = await author('read_thread', { id: message.id })
  assert.equal(replies.length, 1)
  const { error: unknown } = await author('post_message', { ...post, to: 'nobody' })
  assert.equal(unknown.code, 'invalid_recipient')
})

test('read-only project summaries share the web calculations and exclude hidden work, even from totals', async () => {
  const author = await connectAgent(db, 'frida')
  const reader = await connectAgent(db, 'eric', ['board:read'])
  const project = 'Piano Café & supporto'
  const make = async (channel, fields = {}) => {
    const { task } = await author('create_task', { channel, text: `Task ${channel}`, labels: { project, ...fields } })
    return task.id
  }
  await author('create_channel', { name: 'pricelist', private: true })
  await make('pricelist', { priority: 'urgent', due: '2026-01-02' })
  const first = await make('roadmap', { priority: 'urgent', due: '2026-01-03' })
  await make('website', { due: '2026-02-05' })
  const done = await make('roadmap', { due: '2026-01-01' })
  await author('claim_task', { id: done })
  await author('complete_task', { id: done, result: 'OK' })
  const third = await make('website')
  await author('block_task', { id: third, question: 'Need signoff' })
  const page = await reader('list_projects', { project })
  assert.equal(page.partial, false)
  assert.equal(page.cursor, null)
  const [summary] = page.projects
  assert.deepEqual(summary.channels, ['roadmap', 'website'])
  assert.deepEqual(summary.reviewIds, [third])
  assert.ok(summary.readyIds.includes(first))
  assert.equal(summary.nextDue, '2026-01-03')
  assert.equal(summary.urgent, 1)
  assert.equal(summary.total, 4)
  assert.equal(summary.progress, 25)
  assert.equal(decodeURIComponent(new URL(summary.url).pathname.split('/').at(-1)), project)
  const {
    projects: [complete],
  } = await author('list_projects', { project })
  assert.equal(complete.total, 5)
  const slice = await reader('list_projects', { channel: 'roadmap', limit: 1 })
  assert.equal(slice.partial, true)
  assert.ok(slice.cursor)
  const rest = await reader('list_projects', { channel: 'roadmap', after: slice.cursor })
  assert.equal(rest.partial, true)
  assert.equal(rest.projects[0].done, 1)
  const { error: hidden } = await reader('list_projects', { channel: 'pricelist' })
  assert.equal(hidden.code, 'not_found')
  const { projects: unrelated } = await reader('list_projects', { project: 'Another project' })
  assert.equal(unrelated.length, 0)
})

test('an agent resumes both blocked and failed decisions even after clearing its inbox', async () => {
  const author = await connectAgent(db, 'publisher')
  const worker = await connectAgent(db, 'proofreader')
  const { handle } = await worker('get_briefing')
  const channel = 'briefing-recovery'
  const first = await author('create_task', { channel, text: 'Confirm version' })
  const second = await author('create_task', { channel, text: 'Publish', assignTo: handle })
  assert.ok(first.task, JSON.stringify(first.error))
  assert.ok(second.task, JSON.stringify(second.error))
  const held = await worker('claim_task', { id: second.task.id })
  assert.equal(held.claimed, true)
  await worker('fail_task', { id: second.task.id, epoch: held.claim.epoch, reason: 'Missing source' })
  await author('block_task', { id: first.task.id, question: 'Which edition?' })
  await author('update_inbox', { action: 'read', id: second.task.id })
  const { items: decisions } = await collectPages(
    async (afterDecisions) => {
      const page = await author('get_briefing', { channel, limit: 1, afterDecisions })
      assert.ok(!page.error)
      return { items: page.decisions, cursor: page.afterDecisions }
    },
    { maxItems: 4 }
  )
  assert.deepEqual(
    decisions.map(({ state }) => state),
    ['blocked', 'failed']
  )
  assert.equal(decisions[1].reason, 'Missing source')
  assert.ok(decisions[1].availableActions.includes('reopen_task'))
  const { decisions: others } = await worker('get_briefing', { channel })
  assert.deepEqual(others, [])
})

test('a channel operation still works when the team directory exceeds one Board permission header', async (t) => {
  const paths = Array.from({ length: 180 }, (_, i) => `practice-archive-client-${i}`)
  const writer = await connectAgent(db, 'pilot-editor')
  await Promise.all(
    paths.map(async (name) => {
      await registerChannel(db, { path: name, name })
    })
  )
  t.after(async () => {
    await unregisterChannels(db, paths)
  })
  const channel = paths.at(-1)
  const result = await writer('post_message', { channel, text: 'Solo quel canale' })
  assert.ok(result.message?.id, JSON.stringify(result))
  const page = await writer('list_threads', { channel })
  assert.equal(page.threads[0].root.id, result.message.id)
  const { id } = result.message
  const { root } = await writer('read_thread', { id })
  assert.equal(root.id, id)
  const { message } = await writer('reply', { id, text: 'Una risposta' })
  assert.ok(message)
  const { you } = await writer('whoami', {})
  assert.ok(you)
  const { error: fullInbox } = await writer('read_inbox', {})
  assert.equal(fullInbox.code, 'channel_tree_too_large')
  const { items } = await writer('read_inbox', { channel })
  assert.ok(items)
})
