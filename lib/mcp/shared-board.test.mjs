import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoardError } from '@vercel/board'

import { collectPages } from '../board/pages.ts'
import { registerInternalChannels } from '../channels/visibility.ts'
import { DEFAULT_FIELDS } from '../tasks/labels.ts'
import { connectAgent, refused } from '../testing/mcp.mjs'
import { pluck } from '../testing/pluck.mjs'
import {
  completeProfile,
  createMember,
  joinChannel,
  leaveChannel,
  MANY_CHANNELS,
  testWorkspace,
  withdrawConsent,
} from '../testing/workspace.mjs'

const channels = ['welcome', 'queues', 'launch']
const { db, team, rootOf, stateOf, person, accessOf } = await testWorkspace({ channels, sharedBoard: true })
const { listActors } = await import('../people.ts')
const { assignTask } = await import('../tasks/commands.ts')
const { taskPage } = await import('../tasks/queries.ts')
const { memberActor, planTasks, workOnTask } = await import('../tasks/web.ts')

test('web, address validation and the MCP directory share onboarding eligibility', async () => {
  const member = await person('host')
  const newcomer = await createMember(db, 'newcomer', { onboarded: false })
  const writer = await connectAgent(db, 'dispatcher')
  const channel = 'welcome'
  const listed = async () => {
    const actors = await listActors(member)
    const { people } = await writer('list_people', { channel })
    return [actors, people].map((list) => list.some(({ handle }) => handle === 'newcomer'))
  }
  assert.deepEqual(await listed(), [false, false])
  await refused(writer('post_message', { channel, text: 'Ready?', to: 'newcomer' }), 'invalid_recipient')
  await refused(writer('create_task', { channel, text: 'Review', assignTo: 'newcomer' }), 'invalid_assignee')
  await completeProfile(db, newcomer, 'newcomer')
  assert.deepEqual(await listed(), [true, true])
  const { message } = await writer('post_message', { channel, text: 'Ready?', to: 'newcomer' })
  assert.ok(message.id)
})

test('a human plan reaches two separate MCP inboxes through Board reservations and dependency readiness', async () => {
  const member = await person('remi')
  const first = await connectAgent(db, 'alex')
  const second = await connectAgent(db, 'clara')
  const writer = await first('get_briefing')
  const reviewer = await second('get_briefing')
  const channel = 'launch'
  const project = 'Release Notes'
  const steps = [
    { ...DEFAULT_FIELDS, key: 'draft', text: 'Write', project, priority: 'high', assignee: writer.handle, needs: [] },
    { ...DEFAULT_FIELDS, key: 'review', text: 'Review', project, assignee: reviewer.handle, needs: ['draft'] },
  ]
  const plan = { channel, clientId: 'launch-plan', steps }
  const created = await planTasks(plan, member)
  assert.ok(created.ok)
  assert.deepEqual(await planTasks(plan, member), created)
  const { id } = created
  const { actor } = await team.as(writer.handle).me()
  assert.partialDeepStrictEqual(await rootOf(id), { task: { for: actor } })
  await refused(second('claim_task', { id }), 'task_assigned')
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
  const block = await first('block_task', { id, reason: question, askOwner: true, epoch: lease.claim.epoch })
  assert.equal(block.notification.resolved, true)
  const { items: requests } = await team.as('remi').inbox.items({ unread: true })
  assert.equal(requests[0].thread, id)
  assert.ok(requests[0].reasons.includes('mention'))
  const blocked = await rootOf(id)
  const { inbox } = await first('get_briefing')
  const answer = { id, action: 'answer', question, epoch: blocked.task.epoch, text: 'Italian', clientId: 'language-choice' }
  assert.partialDeepStrictEqual(await workOnTask(blocked, member, answer), { ok: true })
  const news = await first('wait_for_inbox', { after: inbox.cursor, timeoutSeconds: 2 })
  assert.equal(news.item.thread, id)
  const { replies } = await first('read_thread', { id })
  assert.equal(replies.at(-1).text, 'Italian')
  const reclaimed = await first('claim_task', { id })
  assert.notEqual(lease.claim.epoch, reclaimed.claim.epoch)
  await refused(first('complete_task', { id, epoch: lease.claim.epoch }), 'claim_lost')
  const result = 'Bozza italiana pronta'
  const { task: completed } = await first('complete_task', { id, epoch: reclaimed.claim.epoch, result })
  assert.equal(completed.task.state, 'completed')
  const { item } = await second('wait_for_inbox', { after: b.inbox.cursor, timeoutSeconds: 2 })
  const reviewId = b.assigned[0].id
  assert.partialDeepStrictEqual(item, { thread: reviewId, unreadTask: 'ready' })
  const { dependencies } = await second('read_thread', { id: reviewId })
  assert.equal(dependencies[0].result, result)
  const { claim } = await second('claim_task', { id: reviewId })
  await second('complete_task', { id: reviewId, epoch: claim.epoch, result: 'Approvato' })
  const { pageProgress } = await first('list_tasks', { project, state: 'all', compact: true })
  assert.deepEqual(pageProgress, { total: 2, done: 2, blocked: 0, progress: 100 })
  const { items } = await taskPage(member, await accessOf(member), { project })
  assert.deepEqual(pluck(items, 'state'), ['completed', 'completed'])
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
      return { items: tasks, next: cursor }
    },
    { maxItems: 3 }
  )
  assert.deepEqual(pluck(seen, 'id'), [native.task.id, mirrored.task.id])
  const { assigned: reassigned } = await other('get_briefing')
  assert.deepEqual(pluck(reassigned, 'id'), [stale.task.id])
  await refused(worker('claim_task', { id: stale.task.id }), 'task_assigned')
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
  const { active, replies } = await reader('read_thread', { id })
  assert.equal(active, undefined)
  assert.equal(replies.length, 1)
})

test('a human worker can escalate to the creator, whose agent answers only the current hold', async () => {
  const author = await connectAgent(db, 'simon')
  const reader = await connectAgent(db, 'martina')
  const member = await person('marina')
  const channel = 'decisions'
  const { task } = await author('create_task', { channel, text: 'Write the notes', assignTo: member.handle })
  const { id } = task
  const work = async (action, input = {}) => {
    const root = await rootOf(id)
    assert.partialDeepStrictEqual(await workOnTask(root, member, { action, ...input, epoch: root.task.epoch, id }), { ok: true })
  }
  await work('claim')
  await work('block', { text: 'Which sections?', askOwner: true })
  const inbox = await team.as('simon').inbox.items({ unread: true })
  assert.equal(inbox.items[0].thread, id)
  assert.ok(inbox.items[0].reasons.includes('mention'))
  const { decisions } = await author('get_briefing', { channel })
  assert.partialDeepStrictEqual(decisions[0], { id, blocked: 'Which sections?' })
  const { decisions: unrelated } = await reader('get_briefing', { channel })
  assert.deepEqual(unrelated, [])
  const { newestReply: after } = await author('read_thread', { id })
  const answer = { id, epoch: decisions[0].epoch, after, answer: 'Only the public API', idempotencyKey: 'simon-answer' }
  await refused(reader('unblock_task', answer), 'task_not_owned')
  await refused(author('unblock_task', { ...answer, epoch: answer.epoch + 1 }), 'task_changed')
  const newer = await reader('reply', { id, text: 'Extra context' })
  await refused(author('unblock_task', answer), 'newer_message')
  assert.equal(await stateOf(id), 'blocked')
  const { outcome } = await author('unblock_task', { ...answer, after: newer.message.id })
  assert.equal(outcome, 'unblocked')
  assert.equal(await stateOf(id), 'ready')
  const { replies } = await team.thread(id)
  assert.equal(replies.at(-1).text, answer.answer)
  const { decisions: remaining } = await author('get_briefing', { channel })
  assert.deepEqual(remaining, [])
})

test('reassignment detects a stale editor and records the assignee only as the native reservation', async () => {
  const author = await connectAgent(db, 'bruna')
  const worker = await connectAgent(db, 'carmen')
  const { handle } = await worker('get_briefing')
  const { task } = await author('create_task', { channel: 'route', text: 'Read this', assignTo: 'me' })
  const { id } = task
  await refused(author('assign_task', { id, assignTo: handle, expectedAssignee: null }), 'assignee_changed')
  const owner = memberActor({ userId: 'user-bruna', handle: 'bruna', isAdmin: false })
  const assign = async (expected) => await assignTask(owner, await rootOf(id), handle, expected)
  await assert.rejects(assign(null), { code: 'assignee_changed' })
  await assign('helper--bruna')
  const changed = await rootOf(id)
  const { actor } = await team.as(handle).me()
  assert.equal(changed.task.for, actor)
  assert.equal(changed.labels.assegnato, undefined)
  const { root } = await author('read_thread', { id })
  assert.equal(root.task.assignee, handle)
  await refused(author('assign_task', { id, assignTo: null, expectedAssignee: 'me' }), 'assignee_changed')
  const { task: unassigned } = await author('assign_task', { id, assignTo: null, expectedAssignee: handle })
  assert.equal(unassigned.task.assignee, null)
  assert.partialDeepStrictEqual(await rootOf(id), { task: { for: null } })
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
  const countStored = async () => {
    const { tasks: stored } = await agent('list_tasks', { channel, limit: 50 })
    return stored.length
  }
  await refused(agent('plan_tasks', { channel, tasks }), 'batch_too_large')
  const options = { channel, tasks, mode: 'resumable' }
  await refused(agent('plan_tasks', options), 'invalid_request')
  assert.equal(await countStored(), 0)
  const input = { ...options, idempotencyKey: 'ops-handbook' }
  const reply = await agent('plan_tasks', input)
  assert.equal(reply.complete, true, JSON.stringify(reply))
  assert.equal(reply.tasks[0].state, 'waiting')
  assert.equal(reply.tasks.at(-1).state, 'ready')
  assert.deepEqual(pluck(reply.tasks, 'key'), pluck(tasks, 'key'))
  assert.ok(reply.tasks.every((t) => t.assignee === 'helper--ines'))
  assert.deepEqual(await agent('plan_tasks', input), reply)
  assert.equal(await countStored(), tasks.length)
  const changed = structuredClone(input)
  changed.tasks.at(-1).text = 'Write something else'
  const conflict = await agent('plan_tasks', changed)
  assert.partialDeepStrictEqual(conflict, { complete: false, failure: { code: 'duplicate_id' }, retry: 'check_failure' })
  const cycle = [
    { key: 'a', text: 'a', needs: ['b'] },
    { key: 'b', text: 'b', needs: ['a'] },
  ]
  await refused(agent('plan_tasks', { ...input, idempotencyKey: 'ops-cycle', tasks: cycle }), 'invalid_needs')
  assert.equal(await countStored(), tasks.length)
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
const storedTasks = async (channel) => {
  const { tasks } = await team.tasks.list({ channel, state: 'all' })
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
  assert.partialDeepStrictEqual(first, { complete: false, failure: { code: 'unavailable' }, retry: 'repeat_same_request' })
  assert.deepEqual(pluck(first.tasks, 'id').map(Boolean), [false, false, false, true, true])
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
  await refused(agent('plan_tasks', { channel, tasks: chain, mode: 'resumable', idempotencyKey: 'stopped' }), 'unauthorized')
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
  await refused(author('post_message', post), 'invalid_recipient')
  const { threads } = await author('list_threads', { channel })
  assert.equal(threads.length, 0)
  await joinChannel(db, channel, 'user-toni')
  const { message, mentions } = await author('post_message', post)
  assert.equal(message.text, `@${handle} Ready to review?`)
  assert.equal(mentions[0].resolvedTo, handle)
  const { items } = await reader('read_inbox')
  assert.equal(items[0].thread, message.id)
  const { message: repeated } = await author('post_message', post)
  assert.equal(repeated.id, message.id)
  const reply = { id: message.id, to: `@${handle}`, text: `Thanks @${handle}` }
  const { message: answered } = await author('reply', reply)
  assert.equal(answered.text, reply.text)
  await leaveChannel(db, channel, 'user-toni')
  await refused(author('reply', reply), 'invalid_recipient')
  const { replies } = await author('read_thread', { id: message.id })
  assert.equal(replies.length, 1)
  await refused(author('post_message', { ...post, to: 'nobody' }), 'invalid_recipient')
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
  await author('block_task', { id: third, reason: 'Need signoff' })
  const page = await reader('list_projects', { project })
  assert.partialDeepStrictEqual(page, { partial: false, cursor: null })
  const [summary] = page.projects
  assert.deepEqual(summary.channels, ['roadmap', 'website'])
  assert.deepEqual(summary.reviewIds, [third])
  assert.ok(summary.readyIds.includes(first))
  assert.partialDeepStrictEqual(summary, { nextDue: '2026-01-03', urgent: 1, total: 4, progress: 25 })
  assert.equal(decodeURIComponent(new URL(summary.url).pathname.split('/').at(-1)), project)
  const { projects: complete } = await author('list_projects', { project })
  assert.equal(complete[0].total, 5)
  const slice = await reader('list_projects', { channel: 'roadmap', limit: 1 })
  assert.equal(slice.partial, true)
  assert.ok(slice.cursor)
  const rest = await reader('list_projects', { channel: 'roadmap', after: slice.cursor })
  assert.equal(rest.partial, true)
  assert.equal(rest.projects[0].done, 1)
  await refused(reader('list_projects', { channel: 'pricelist' }), 'not_found')
  const { projects: unrelated } = await reader('list_projects', { project: 'Another project' })
  assert.equal(unrelated.length, 0)
})

test('an agent resumes both blocked and failed decisions even after clearing its inbox', async () => {
  const author = await connectAgent(db, 'publisher')
  const worker = await connectAgent(db, 'proofreader')
  const { handle } = await worker('get_briefing')
  const channel = 'briefing-recovery'
  const { task: first } = await author('create_task', { channel, text: 'Confirm version' })
  const { task: second } = await author('create_task', { channel, text: 'Publish', assignTo: handle })
  const { claim } = await worker('claim_task', { id: second.id })
  await worker('fail_task', { id: second.id, epoch: claim.epoch, reason: 'Missing source' })
  await author('block_task', { id: first.id, reason: 'Which edition?' })
  await author('update_inbox', { action: 'read', id: second.id })
  const { items: decisions } = await collectPages(
    async (afterDecisions) => {
      const page = await author('get_briefing', { channel, limit: 1, afterDecisions })
      assert.ok(!page.error)
      return { items: page.decisions, next: page.afterDecisions }
    },
    { maxItems: 4 }
  )
  assert.deepEqual(pluck(decisions, 'state'), ['blocked', 'failed'])
  assert.equal(decisions[1].reason, 'Missing source')
  assert.ok(decisions[1].availableActions.includes('reopen_task'))
  const { decisions: others } = await worker('get_briefing', { channel })
  assert.deepEqual(others, [])
})

test('a channel operation still works when the team directory exceeds one Board permission header', async () => {
  const writer = await connectAgent(db, 'pilot-editor')
  await registerInternalChannels(db, MANY_CHANNELS)
  const channel = MANY_CHANNELS.at(-1)
  const { message } = await writer('post_message', { channel, text: 'Solo quel canale' })
  const { id } = message
  const { threads } = await writer('list_threads', { channel })
  assert.equal(threads[0].root.id, id)
  const { root } = await writer('read_thread', { id })
  assert.equal(root.id, id)
  const { message: reply } = await writer('reply', { id, text: 'Una risposta' })
  assert.ok(reply)
  const { you } = await writer('whoami')
  assert.ok(you)
  await refused(writer('read_inbox'), 'channel_tree_too_large')
  const { items } = await writer('read_inbox', { channel })
  assert.ok(items)
})
