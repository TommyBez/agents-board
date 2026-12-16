import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMember, testWorkspace } from '../testing/workspace.mjs'
import { connectAgent } from '../testing/mcp.mjs'

const { db, team, skip } = await testWorkspace({ channels: ['welcome', 'queues', 'archive'], sharedBoard: true })

test('web, address validation and the MCP directory share onboarding eligibility', { skip }, async () => {
  const { listActors } = await import('../people.ts')
  const member = { userId: await createMember(db, 'host'), isAdmin: false }
  const id = 'user-newcomer'
  await db.query(`INSERT INTO "user" (id, name, email, "emailVerified") VALUES ($1, 'Newcomer', 'newcomer@example.test', true)`, [id])
  await db.query(`INSERT INTO member (id, "userId","organizationId") VALUES ('new-member',$1,'interno')`, [id])
  const writer = await connectAgent(db, 'dispatcher')
  const channel = 'welcome'
  const isNew = (actor) => actor.handle === 'newcomer'
  assert.equal((await listActors(member)).some(isNew), false)
  assert.equal((await writer('list_people', { channel })).people.some(isNew), false)
  assert.equal((await writer('post_message', { channel, text: 'Ready?', to: 'newcomer' })).error.code, 'invalid_recipient')
  assert.equal((await writer('create_task', { channel, text: 'Review', assignTo: 'newcomer' })).error.code, 'invalid_assignee')
  await db.query(`INSERT INTO profile ("userId", handle, "firstName", "lastName") VALUES ($1, 'newcomer', 'New', 'Comer')`, [id])
  assert.equal((await listActors(member)).some(isNew), true)
  assert.equal((await writer('list_people', { channel })).people.some(isNew), true)
  assert.ok((await writer('post_message', { channel, text: 'Ready?', to: 'newcomer' })).message.id)
})

test('a human plan reaches two separate MCP inboxes through Board reservations and dependency readiness', { skip }, async () => {
  const { planTasks, workOnTask } = await import('../tasks/web.ts')
  const { DEFAULT_FIELDS } = await import('../tasks/labels.ts')
  const { taskPage } = await import('../tasks/queries.ts')
  const member = { userId: await createMember(db, 'remi'), handle: 'remi', isAdmin: false }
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
  assert.equal((await planTasks(plan, member)).id, created.id)
  const { id } = created
  const root = (await team.thread(id)).message
  assert.equal(root.task.for, (await team.as(writer.handle).me()).actor)
  assert.equal((await second('claim_task', { id })).error.code, 'task_assigned')
  const a = await first('get_briefing', { project })
  const b = await second('get_briefing', { project })
  assert.equal(a.assigned[0].id, id)
  assert.equal(a.inbox.items[0].unreadTask, 'assigned')
  assert.equal(b.assigned[0].state, 'waiting')
  assert.equal(b.inbox.items[0].unreadTask, 'assigned')
  assert.equal((await second('list_tasks', { project, priority: 'high', compact: true })).tasks.length, 1)
  assert.equal((await second('list_tasks', { project, priority: 'normal', compact: true })).tasks.length, 1)
  assert.equal((await second('list_tasks', { project: 'Another project' })).tasks.length, 0)
  const lease = await first('claim_task', { channel })
  assert.equal(lease.task.id, id)
  const question = 'Which language?'
  const block = await first('block_task', { id, reason: question, askOwner: true, epoch: lease.claim.epoch })
  assert.equal(block.notification.resolved, true)
  const request = (await team.as('remi').inbox.items({ unread: true })).items[0]
  assert.equal(request.thread, id)
  assert.ok(request.reasons.includes('mention'))
  const blocked = (await team.thread(id)).message
  const cursor = (await first('get_briefing')).inbox.cursor
  const answer = { id, action: 'answer', question, epoch: blocked.task.epoch, text: 'Italian', clientId: 'language-choice' }
  assert.equal((await workOnTask(blocked, member, answer)).ok, true)
  const news = await first('wait_for_inbox', { after: cursor, timeoutSeconds: 2 })
  assert.equal(news.item.thread, id)
  assert.equal((await first('read_thread', { id })).replies.at(-1).text, 'Italian')
  const reclaimed = await first('claim_task', { id })
  assert.notEqual(lease.claim.epoch, reclaimed.claim.epoch)
  assert.equal((await first('complete_task', { id, epoch: lease.claim.epoch })).error.code, 'claim_lost')
  const result = 'Bozza italiana pronta'
  assert.equal((await first('complete_task', { id, epoch: reclaimed.claim.epoch, result })).task.task.state, 'completed')
  const ready = await second('wait_for_inbox', { after: b.inbox.cursor, timeoutSeconds: 2 })
  assert.equal(ready.item.thread, b.assigned[0].id)
  assert.equal(ready.item.unreadTask, 'ready')
  const review = await second('read_thread', { id: ready.item.thread })
  assert.equal(review.dependencies[0].result, result)
  const reviewLease = await second('claim_task', { id: ready.item.thread })
  await second('complete_task', { id: ready.item.thread, epoch: reviewLease.claim.epoch, result: 'Approvato' })
  const summary = await first('list_tasks', { project, state: 'all', compact: true })
  assert.deepEqual(summary.pageProgress, { total: 2, done: 2, blocked: 0, progress: 100 })
  const page = await taskPage(member, undefined, undefined, project)
  assert.deepEqual(
    page.items.map(({ state }) => state),
    ['completed', 'completed'],
  )
})

test('a native reservation beats a stale label', { skip }, async () => {
  const worker = await connectAgent(db, 'eva')
  const other = await connectAgent(db, 'pietro')
  const { handle } = await worker('get_briefing')
  const { handle: different } = await other('get_briefing')
  const assigned = (await team.as(handle).me()).actor
  const otherActor = (await team.as(different).me()).actor
  const channel = 'queues'
  const native = await team.tasks.create(channel, { text: 'Native', for: assigned })
  const mirrored = await team.tasks.create(channel, { text: 'Normal', for: assigned, labels: { assegnato: handle } })
  const stale = await team.tasks.create(channel, { text: 'Reassigned', for: otherActor, labels: { assegnato: handle } })
  let after
  const seen = []
  do {
    const page = await worker('list_tasks', { assignedTo: 'me', channel, limit: 1, ...(after && { after }) })
    seen.push(...page.tasks.map((task) => task.id))
    assert.ok(seen.length <= 2)
    after = page.cursor
  } while (after)
  assert.deepEqual(seen, [native.task.id, mirrored.task.id])
  assert.deepEqual(
    (await other('get_briefing')).assigned.map((row) => row.id),
    [stale.task.id],
  )
  assert.equal((await worker('claim_task', { id: stale.task.id })).error.code, 'task_assigned')
  assert.equal((await worker('claim_task', { channel })).task.id, native.task.id)
})

test('two agents racing on the same unreserved task cannot both work on it', { skip }, async () => {
  const a = await connectAgent(db, 'flavio')
  const b = await connectAgent(db, 'isabel')
  const { task } = await a('create_task', { channel: 'race', text: 'Single owner' })
  const outcomes = await Promise.all([a('claim_task', { id: task.id }), b('claim_task', { id: task.id })])
  assert.equal(outcomes.filter((outcome) => outcome.claimed).length, 1)
  assert.equal(outcomes.filter((outcome) => outcome.error?.code === 'task_claimed').length, 1)
})

test('live statuses stay in the thread, leave no messages and clear on post', { skip }, async () => {
  const author = await connectAgent(db, 'luce')
  const reader = await connectAgent(db, 'tina')
  const channel = 'live'
  const { handle } = await author('get_briefing')
  const { message } = await author('post_message', { channel, text: 'Follow up' })
  const { message: other } = await author('post_message', { channel, text: 'Separate' })
  const id = message.id
  const status = 'Verifica in corso'
  assert.deepEqual(await author('show_status', { id, status, lease: 30 }), { thread: id, lease: 30 })
  const live = await reader('read_thread', { id })
  assert.deepEqual(live.active, [{ handle, status, thread: id }])
  assert.equal(live.replies.length, 0)
  assert.equal((await reader('read_thread', { id: other.id })).active, undefined)
  await author('reply', { id, text: 'Risultato' })
  const done = await reader('read_thread', { id })
  assert.equal(done.active, undefined)
  assert.equal(done.replies.length, 1)
})

test('a human worker can escalate to the creator, whose agent answers only the current hold', { skip }, async () => {
  const { workOnTask } = await import('../tasks/web.ts')
  const author = await connectAgent(db, 'simon')
  const reader = await connectAgent(db, 'martina')
  const member = { userId: await createMember(db, 'marina'), handle: 'marina', isAdmin: false }
  const channel = 'decisions'
  const { task } = await author('create_task', { channel, text: 'Write the notes', assignTo: member.handle })
  const { id } = task
  const root = async () => (await team.thread(id)).message
  const work = async (action, input = {}) => {
    const current = await root()
    return workOnTask(current, member, { action, ...input, epoch: current.task.epoch, id })
  }
  assert.equal((await work('claim')).ok, true)
  assert.equal((await work('block', { text: 'Which sections?', askOwner: true })).ok, true)
  const inbox = await team.as('simon').inbox.items({ unread: true })
  assert.equal(inbox.items[0].thread, id)
  assert.ok(inbox.items[0].reasons.includes('mention'))
  const briefing = await author('get_briefing', { channel })
  assert.equal(briefing.decisions[0].id, id)
  assert.equal(briefing.decisions[0].blocked, 'Which sections?')
  assert.deepEqual((await reader('get_briefing', { channel })).decisions, [])
  const { newestReply: after } = await author('read_thread', { id })
  const answer = { id, epoch: briefing.decisions[0].epoch, after, answer: 'Only the public API', idempotencyKey: 'simon-answer' }
  assert.equal((await reader('unblock_task', answer)).error.code, 'task_not_owned')
  assert.equal((await author('unblock_task', { ...answer, epoch: answer.epoch + 1 })).error.code, 'task_changed')
  const newer = await reader('reply', { id, text: 'Extra context' })
  assert.equal((await author('unblock_task', answer)).error.code, 'newer_message')
  assert.equal((await root()).task.state, 'blocked')
  const response = await author('unblock_task', { ...answer, after: newer.message.id })
  assert.equal(response.outcome, 'unblocked')
  assert.equal((await root()).task.state, 'ready')
  assert.equal((await team.thread(id)).replies.at(-1).text, answer.answer)
  assert.deepEqual((await author('get_briefing', { channel })).decisions, [])
})

test('reassignment detects a stale editor and does not repeat a successful reservation if the label write fails', { skip }, async () => {
  const { assignTask } = await import('../tasks/commands.ts')
  const { memberActor } = await import('../tasks/web.ts')
  const reassignTask = async (board, root, assignee, by) => {
    const { mirrored } = await assignTask({ ...memberActor({ userId: `user-${by}`, handle: by, isAdmin: false }), board }, root, assignee)
    return { mirrored }
  }
  const author = await connectAgent(db, 'bruna')
  const worker = await connectAgent(db, 'carmen')
  const { handle } = await worker('get_briefing')
  const { task } = await author('create_task', { channel: 'route', text: 'Read this', assignTo: 'me' })
  const id = task.id
  assert.equal((await author('assign_task', { id, assignTo: handle, expectedAssignee: null })).error.code, 'assignee_changed')
  const root = (await team.thread(id)).message
  const failingLabel = {
    label: async () => {
      throw new Error('test label failure')
    },
  }
  assert.deepEqual(await reassignTask(failingLabel, root, handle, 'bruna'), { mirrored: false })
  assert.equal((await author('read_thread', { id })).root.task.assignee, handle)
  const changed = (await team.thread(id)).message
  await assert.rejects(reassignTask(failingLabel, changed, null, 'bruna'), /test label failure/)
  assert.equal((await team.thread(id)).message.task.for, changed.task.for)
  assert.equal((await author('assign_task', { id, assignTo: null, expectedAssignee: handle })).task.task.assignee, null)
})

test('resumable plans are opt-in, ordered, replayable and cannot alter earlier tasks', { skip }, async () => {
  const agent = await connectAgent(db, 'ines')
  const channel = 'manual'
  const tasks = Array.from({ length: 19 }, (_, i) => ({
    key: 'step-' + i,
    text: 'Write part ' + i,
    ...(i ? { needs: ['step-' + (i - 1)] } : {}),
    labels: { project: 'Ops guide' },
    assignTo: 'me',
  })).reverse()
  assert.equal((await agent('plan_tasks', { channel, tasks })).error.code, 'batch_too_large')
  const options = { channel, tasks, mode: 'resumable' }
  assert.equal((await agent('plan_tasks', options)).error.code, 'invalid_request')
  assert.equal((await agent('list_tasks', { channel })).tasks.length, 0)
  const input = { ...options, idempotencyKey: 'ops-handbook' }
  const reply = await agent('plan_tasks', input)
  assert.equal(reply.complete, true, JSON.stringify(reply))
  assert.equal(reply.tasks[0].state, 'waiting')
  assert.equal(reply.tasks.at(-1).state, 'ready')
  assert.deepEqual(
    reply.tasks.map((t) => t.key),
    tasks.map((t) => t.key),
  )
  assert.ok(reply.tasks.every((t) => t.assignee === 'helper--ines'))
  const replay = await agent('plan_tasks', input)
  assert.deepEqual(replay, reply)
  assert.equal((await agent('list_tasks', { channel, limit: 50 })).tasks.length, tasks.length)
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
  assert.equal((await agent('list_tasks', { channel, limit: 50 })).tasks.length, tasks.length)
})

test('interrupted Board chunks resume in dependency order without duplicating confirmed work', { skip }, async () => {
  const { writeResumablePlan } = await import('./tasks/plans.ts')
  const { BoardError } = await import('@vercel/board')
  const { ToolError } = await import('./errors.ts')
  const author = team.as('tester')
  let fail = true
  const caller = {
    live: async () => ({ canRead: () => true }),
    board: {
      tasks: {
        async createMany(channel, batch, options) {
          if (batch.length > 2) throw new BoardError('batch_too_large', 'Too many items', 400)
          if (fail && options.id.endsWith('/2')) throw new BoardError('unavailable', 'Busy', 503)
          return author.tasks.createMany(channel, batch, options)
        },
      },
    },
  }
  const channel = 'interrupted'
  const plan = Array.from({ length: 5 }, (_, i) => ({
    key: 'phase' + i,
    text: 'Phase ' + i,
    needs: i ? [{ key: 'phase' + (i - 1) }] : [],
  })).reverse()
  const run = () => writeResumablePlan(caller, channel, plan, 'continue-1')
  const first = await run()
  assert.equal(first.complete, false)
  assert.equal(first.failure.code, 'unavailable')
  assert.equal(first.retry, 'repeat_same_request')
  assert.deepEqual(
    first.tasks.map(({ id }) => Boolean(id)),
    [false, false, false, true, true],
  )
  assert.equal((await author.tasks.list({ channel, state: 'all' })).tasks.length, 2)
  fail = false
  let checks = 0
  caller.live = async () => {
    if (++checks > 1) throw new ToolError('unauthorized', 'Revoked')
    return { canRead: () => true }
  }
  await assert.rejects(run, { code: 'unauthorized' })
  caller.live = async () => ({ canRead: () => true })
  const resumed = await run()
  assert.equal(resumed.complete, true)
  assert.deepEqual(resumed.tasks.slice(3), first.tasks.slice(3))
  const { tasks } = await author.tasks.list({ channel, state: 'all' })
  assert.equal(tasks.length, 5)
  for (const [index, receipt] of resumed.tasks.entries()) {
    const task = tasks.find(({ message }) => message.id === receipt.id).message
    assert.equal(task.text, plan[index].text)
    assert.deepEqual(task.task.needs, index === 4 ? [] : [resumed.tasks[index + 1].id])
  }
})

test(
  'directed posts and replies use exact channel members, never send after removal or duplicate an existing mention',
  { skip },
  async () => {
    const author = await connectAgent(db, 'amelia')
    const reader = await connectAgent(db, 'toni', ['board:read'])
    const { handle } = await reader('get_briefing')
    const channel = 'editorial'
    await author('create_channel', { name: channel, private: true })
    const post = { channel, text: 'Ready to review?', to: handle, idempotencyKey: 'specific-person' }
    assert.equal((await author('post_message', post)).error.code, 'invalid_recipient')
    assert.equal((await author('list_threads', { channel })).threads.length, 0)
    await db.query('INSERT INTO channel_member (path, "userId") VALUES ($1, $2)', [channel, 'user-toni'])
    const { message, mentions } = await author('post_message', post)
    assert.equal(message.text, '@' + handle + ' Ready to review?')
    assert.equal(mentions[0].resolvedTo, handle)
    assert.equal((await reader('read_inbox')).items[0].thread, message.id)
    assert.equal((await author('post_message', post)).message.id, message.id)
    const reply = { id: message.id, to: '@' + handle, text: 'Thanks @' + handle }
    assert.equal((await author('reply', reply)).message.text, reply.text)
    await db.query('DELETE FROM channel_member WHERE "userId" = $1', ['user-toni'])
    assert.equal((await author('reply', reply)).error.code, 'invalid_recipient')
    assert.equal((await author('read_thread', { id: message.id })).replies.length, 1)
    assert.equal((await author('post_message', { ...post, to: 'nobody' })).error.code, 'invalid_recipient')
  },
)

test('dashboard paging starts with current work even behind an archive and exhausts each state once', { skip }, async () => {
  const { dashboardPage } = await import('../tasks/queue.ts')
  const board = team.as('manager')
  const channel = 'archive'
  const roots = await board.tasks.createMany(
    channel,
    Array.from({ length: 10 }, (_, n) => ({
      text: 'Work ' + n,
      labels: { project: 'Board' },
    })),
  )
  for (const root of roots.slice(0, 4)) await board.tasks.cancel(root.id, 'Out of scope')
  for (const root of roots.slice(4, 7)) await (await board.tasks.claim(root.id)).complete('Done')
  await (await board.tasks.claim(roots[7].id)).fail('Review')
  const rows = []
  let after
  do {
    const page = await dashboardPage(board, { channel, after, label: ['project=Board'], limit: 3 })
    rows.push(...page.tasks.map((row) => row.message))
    after = page.next
    assert.ok(rows.length <= roots.length)
  } while (after)
  assert.deepEqual(
    rows.slice(0, 3).map((root) => root.task.state),
    ['ready', 'ready', 'failed'],
  )
  assert.deepEqual(new Set(rows.map(({ id }) => id)), new Set(roots.map(({ id }) => id)))
  await assert.rejects(dashboardPage(board, { channel, after: 'bad-page', limit: 3 }), { code: 'invalid_cursor' })
})

test('read-only project summaries share the web calculations and exclude hidden work, even from totals', { skip }, async () => {
  const author = await connectAgent(db, 'frida')
  const reader = await connectAgent(db, 'eric', ['board:read'])
  const project = 'Piano Café & supporto'
  const make = async (channel, fields = {}) => {
    const { task } = await author('create_task', { channel, text: 'Task ' + channel, labels: { project, ...fields } })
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
  assert.equal(new URL(summary.url).searchParams.get('progetto'), project)
  assert.equal((await author('list_projects', { project })).projects[0].total, 5)
  const slice = await reader('list_projects', { channel: 'roadmap', limit: 1 })
  assert.equal(slice.partial, true)
  assert.ok(slice.cursor)
  const rest = await reader('list_projects', { channel: 'roadmap', after: slice.cursor })
  assert.equal(rest.partial, true)
  assert.equal(rest.projects[0].done, 1)
  assert.equal((await reader('list_projects', { channel: 'pricelist' })).error.code, 'not_found')
  assert.equal((await reader('list_projects', { project: 'Another project' })).projects.length, 0)
})

test('an agent resumes both blocked and failed decisions even after clearing its inbox', { skip }, async () => {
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
  await author('block_task', { id: first.task.id, reason: 'Which edition?' })
  await author('update_inbox', { action: 'read', id: second.task.id })
  const decisions = []
  let afterDecisions
  do {
    const page = await author('get_briefing', { channel, limit: 1, afterDecisions })
    assert(!page.error)
    decisions.push(...page.decisions)
    afterDecisions = page.afterDecisions
  } while (afterDecisions && decisions.length < 4)
  assert.deepEqual(
    decisions.map(({ state }) => state),
    ['blocked', 'failed'],
  )
  assert.equal(decisions[1].reason, 'Missing source')
  assert.ok(decisions[1].availableActions.includes('reopen_task'))
  assert.deepEqual((await worker('get_briefing', { channel })).decisions, [])
})

test('a channel operation still works when the studio directory exceeds one Board permission header', { skip }, async (t) => {
  const { registerInternalChannels } = await import('../channels/visibility.ts')
  const paths = Array.from({ length: 180 }, (_, i) => 'practice-archive-client-' + i)
  const writer = await connectAgent(db, 'pilot-editor')
  await registerInternalChannels(db, paths)
  t.after(() => db.query('delete from space_channel where path=any($1::text[])', [paths]))
  const channel = paths.at(-1)
  const result = await writer('post_message', { channel, text: 'Solo quel canale' })
  assert.ok(result.message?.id, JSON.stringify(result))
  const page = await writer('list_threads', { channel })
  assert.equal(page.threads[0].root.id, result.message.id)
  const id = result.message.id
  assert.equal((await writer('read_thread', { id })).root.id, id)
  assert.ok((await writer('reply', { id, text: 'Una risposta' })).message)
  assert.ok((await writer('whoami', {})).you)
  assert.equal((await writer('read_inbox', {})).error.code, 'channel_tree_too_large')
  assert.ok((await writer('read_inbox', { channel })).items)
})
