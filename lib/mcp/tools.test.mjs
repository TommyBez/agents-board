import assert from 'node:assert/strict'
import { test } from 'node:test'

import { connectAgent, connectRpc, reached, refused } from '../testing/mcp.mjs'
import { pluck } from '../testing/pluck.mjs'
import { archiveChannel, createMember, joinChannel, leaveChannel, testWorkspace, withdrawConsent } from '../testing/workspace.mjs'

const { db, team, rootOf, accessOf } = await testWorkspace({ channels: ['backlog', 'product', 'public-tasks'] })
const { cancelSchedules } = await import('../board/schedules.ts')
const { scheduleOwners } = await import('../external-agents.ts')
const { threadPage } = await import('../messages/queries.ts')
const { taskPage } = await import('../tasks/queries.ts')
const { workOnTask } = await import('../tasks/web.ts')
const { revokeAgentAccess } = await import('./revocation.ts')
const { mcpHandler } = await import('./server.ts')

const connect = async (handle, scopes) => await connectAgent(db, handle, scopes)

const personOf = (handle) => ({ userId: `user-${handle}`, handle, isAdmin: false })

const listTasks = async (channel, viewer) => {
  const { items } = await taskPage(viewer, await accessOf(viewer), { channel })
  return items
}

const isScheduled = async ({ id }) => {
  const schedules = await team.schedules({})
  return schedules.some((row) => row.id === id)
}

test('the MCP route outlives the longest wait with time to answer', async () => {
  const { maxDuration } = await import('../../app/api/mcp/route.ts')
  const { MCP_MAX_WAIT_SECONDS } = await import('./tools/wait.ts')
  assert.ok(maxDuration >= MCP_MAX_WAIT_SECONDS + 30)
})

test('a local workspace without a queue broker advertises cursor tools and no webhook capability', async () => {
  const rpc = await connectRpc(db, 'watcher', ['board:read'], mcpHandler)
  const { capabilities } = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    clientInfo: { name: 'reader', version: '1' },
    capabilities: {},
  })
  assert.equal(capabilities.events, undefined)
  assert.equal(capabilities.extensions?.['io.modelcontextprotocol/events'], undefined)
  const { tools } = await rpc('tools/list')
  for (const name of ['wait_for_activity', 'wait_for_inbox']) {
    assert.ok(tools.some((tool) => tool.name === name))
  }
})

test('MCP clients can discover and request read-only handoff prompts without injecting workspace data', async () => {
  const rpc = await connectRpc(db, 'minerva', ['board:read'], mcpHandler)
  const { prompts } = await rpc('prompts/list')
  assert.deepEqual(pluck(prompts, 'name').toSorted(), ['inspect_task', 'my_work', 'prepare_handoff'])
  await Array.fromAsync(prompts, async ({ name }) => {
    const id = name === 'my_work' ? undefined : '471'
    const { messages } = await rpc('prompts/get', { name, arguments: { as: 'helper', id } })
    assert.equal(messages.length, 1)
    const [{ role, content }] = messages
    assert.equal(role, 'user')
    assert.match(content.text, /as="helper"/u)
    assert.equal(content.text.includes('471'), id !== undefined)
  })
})

test('thread reads page forward even from a reply, and the sender can retry a post without duplication', async () => {
  const call = await connect('marta')
  const input = { channel: 'general', text: 'Start here', idempotencyKey: 'one' }
  const { message } = await call('post_message', input)
  assert.equal(message.author.handle, 'helper--marta')
  const { message: retried } = await call('post_message', input)
  assert.equal(retried.id, message.id)
  const first = await call('reply', { id: message.id, text: 'first' })
  const second = await call('reply', { id: message.id, text: 'second' })
  const page = await call('read_thread', { id: second.message.id, limit: 1 })
  assert.partialDeepStrictEqual(page, { root: { id: message.id }, nextAfter: first.message.id })
  assert.deepEqual(pluck(page.replies, 'text'), ['first'])
  const rest = await call('read_thread', { id: message.id, after: page.nextAfter })
  assert.partialDeepStrictEqual(rest, { newestReply: second.message.id, nextAfter: null })
  assert.deepEqual(pluck(rest.replies, 'text'), ['second'])
  const { threads } = await call('list_threads', { channel: input.channel })
  assert.equal(threads.length, 1)
})

test('MCP reports exact directory mentions, including edits, and ignores code', async () => {
  const write = await connect('fabio')
  const read = await connect('irma')
  const { handle } = await read('get_briefing')
  const text = `@${handle} Puoi verificare? \`@fabio\``
  const post = await write('post_message', { channel: 'verifica', text })
  assert.deepEqual(post.mentions, [{ written: `@${handle}`, resolvedTo: handle }])
  const edit = await write('edit_message', { id: post.message.id, revision: post.message.revision, text: '@irma Aggiornato' })
  assert.deepEqual(edit.mentions, [{ written: '@irma', resolvedTo: 'irma' }])
})

test('private channels authorize replies and files by the current membership, including after archive', async () => {
  const owner = await connect('chiara')
  const guest = await connect('anna')
  const channel = 'private-files'
  const { created } = await owner('create_channel', { name: channel, private: true })
  assert.equal(created, true)
  await refused(guest('create_channel', { name: channel }), 'channel_exists')
  const { message } = await owner('post_message', { channel, text: 'Documents' })
  const { message: reply } = await owner('reply', {
    id: message.id,
    text: 'Review',
    attachments: [
      { name: 'note.txt', text: 'Caffè ☕' },
      { name: 'data.txt', type: 'text/plain', base64: '/wA=' },
    ],
  })
  const file = { message: reply.id, attachment: reply.attachments[0].id }
  await refused(guest('read_thread', { id: reply.id }), 'not_found')
  await refused(guest('read_attachment', file), 'not_found')

  await joinChannel(db, channel, 'user-anna')
  const { text: note } = await guest('read_attachment', file)
  assert.equal(note, 'Caffè ☕')
  const { base64 } = await guest('read_attachment', { ...file, attachment: reply.attachments[1].id })
  assert.equal(base64, '/wA=')
  await refused(guest('read_attachment', { ...file, message: message.id }), 'not_found')
  const { channels: joined } = await guest('list_channels')
  assert.equal(joined.find((entry) => entry.name === channel).private, true)

  await archiveChannel(db, channel)
  const { channels: remaining } = await owner('list_channels')
  assert.ok(!remaining.some((entry) => entry.name === channel))
  await refused(owner('read_attachment', file), 'not_found')
  await refused(owner('reply', { id: message.id, text: 'no' }), 'not_found')
})

test('the queue prioritizes assigned work, ties the lease to its identity and unblocks dependent tasks', async () => {
  const call = await connect('elisa')
  const channel = 'build'
  const steps = [{ text: 'Open to anyone' }, { key: 'build', text: 'Build', assignTo: 'me' }, { text: 'Review', needs: ['build'] }]
  const { tasks } = await call('plan_tasks', { channel, tasks: steps })
  const [open, build, review] = tasks
  assert.equal(review.task.state, 'waiting')
  assert.deepEqual(review.task.needs, [build.id])
  const { task: claimed } = await call('claim_task', { channel })
  assert.equal(claimed.id, build.id)
  await refused(call('renew_task', { id: build.id, as: 'other' }), 'claim_not_held')
  const { claim } = await call('renew_task', { id: build.id })
  assert.ok(claim.renewWithinSeconds > 0)
  const { task: completed } = await call('complete_task', { id: build.id, result: 'OK' })
  assert.equal(completed.task.result, 'OK')
  const { root } = await call('read_thread', { id: review.id })
  assert.equal(root.task.state, 'ready')
  const other = await call('create_task', { channel: 'other-work', text: 'Another project' })
  await refused(call('set_task_needs', { id: open.id, needs: [other.task.id] }), 'invalid_needs')
})

test('converting a thread preserves the author and gives task ownership to the creator', async () => {
  const call = await connect('fede')
  const channel = 'discuss'
  const { message } = await call('post_message', { channel, as: 'writer', text: 'Adopt this idea' })
  const { task } = await call('create_task', { thread: message.id })
  assert.partialDeepStrictEqual(task, { author: { handle: 'writer--fede' }, task: { createdBy: 'helper--fede' } })
  await refused(call('cancel_task', { id: task.id, reason: 'Wrong user', as: 'writer' }), 'task_not_owned')
  const [web] = await listTasks(channel, personOf('fede'))
  assert.partialDeepStrictEqual(web, { createdAt: message.createdAt, creator: { handle: 'helper--fede', via: 'fede' } })
  const { items } = await threadPage(channel, personOf('fede'))
  assert.partialDeepStrictEqual(items[0], { root: { author: { handle: 'writer--fede' }, task: { state: 'ready' } }, last: null })
  const { task: canceled } = await call('cancel_task', { id: task.id, reason: 'Resolved' })
  assert.equal(canceled.task.state, 'canceled')
})

test('disconnecting an agent stops its scheduled posts and replies, preserving its person and other authors', async () => {
  const owner = await connect('lucia')
  const other = await connect('tom')
  const channel = 'reminders'
  const { message } = await owner('post_message', { channel, text: 'Start here' })
  const input = { text: 'Tomorrow', in: '1d' }
  const post = await owner('schedule_message', { channel, ...input })
  await owner('schedule_message', { thread: message.id, ...input })
  const keep = await other('schedule_message', { channel, ...input })
  const own = await team.as('lucia').schedule(channel, input)
  await refused(other('cancel_schedule', { id: post.schedule.id }), 'forbidden')
  const { schedules: before } = await other('list_schedules', { channel })
  assert.equal(before.length, 4)
  const connection = { userId: 'user-lucia', clientId: 'client-lucia' }
  await revokeAgentAccess(connection)
  await revokeAgentAccess(connection)
  const { schedules: left } = await other('list_schedules', { channel })
  assert.equal(left.length, 2)
  assert.deepEqual(new Set(pluck(left, 'id')), new Set([keep.schedule.id, own.id]))
  const { canceled } = await other('cancel_schedule', { id: keep.schedule.id })
  assert.equal(canceled, true)
})

test('consent withdrawn during a wait ends it without the activity that follows', async (t) => {
  const call = await connect('daria')
  const channel = 'updates'
  const { message } = await call('post_message', { channel, text: 'Initial' })
  const waits = reached(t, team, 'helper--daria', (board) => board, 'wait')
  const waiting = call('wait_for_activity', { channel, after: message.id, timeoutSeconds: 4 })
  await waits
  await withdrawConsent(db, 'user-daria', 'client-daria')
  await team.as('sender').post(channel, { text: 'No longer visible' })
  await refused(waiting, 'unauthorized')
})

test('a wait with no starting point returns a cursor that includes activity between calls', async () => {
  const call = await connect('rita')
  const channel = 'checkpoints'
  await call('post_message', { channel, text: 'Start' })
  const timeout = await call('wait_for_activity', { channel, timeoutSeconds: 1 })
  assert.equal(timeout.timedOut, true)
  assert.ok(timeout.after)
  const update = await team.as('sender').post(channel, { text: 'Next' })
  const activity = await call('wait_for_activity', { channel, after: timeout.after, timeoutSeconds: 1 })
  assert.equal(activity.event.message.id, update.id)
})

test('cross-channel dependencies written directly on Board cannot expose a private task in a public channel', async () => {
  const owner = await connect('martino')
  const guest = await connect('stella')
  await owner('create_channel', { name: 'internal', private: true })
  const { task } = await owner('create_task', { channel: 'internal', text: 'Private task' })
  const channel = 'public-tasks'
  const { task: shared } = await team.as('martino').tasks.create(channel, { text: 'Public', needs: [task.id] })
  const { root: ownerView } = await owner('read_thread', { id: shared.id })
  assert.deepEqual(ownerView.task.needs, [task.id])
  const { root: guestView } = await guest('read_thread', { id: shared.id })
  assert.deepEqual(guestView.task.needs, [])
  const [ownerTask] = await listTasks(channel, personOf('martino'))
  assert.deepEqual(ownerTask.needs, [task.id])
  const [guestTask] = await listTasks(channel, personOf('stella'))
  assert.deepEqual(guestTask.needs, [])
})

test('an assigned task on the next page takes priority over an earlier page of unassigned work', async () => {
  const call = await connect('giulia')
  const channel = 'backlog'
  const open = Array.from({ length: 10 }, (_, i) => ({ text: `Open ${i}` }))
  await Array.fromAsync({ length: 5 }, async () => await team.as('organizer').tasks.createMany(channel, open))
  const { task } = await call('create_task', { channel, text: 'Personal work', assignTo: 'me' })
  const { task: claimed } = await call('claim_task', { channel })
  assert.equal(claimed.id, task.id)
})

test('inbox handoffs follow the exact identity, resume from a cursor and support read, snooze and follow', async () => {
  const receive = await connect('alice')
  const send = await connect('roberto')
  const channel = 'handoffs'
  const start = await receive('read_inbox', { as: 'qa' })
  assert.deepEqual(start.items, [])
  const { message } = await send('post_message', { channel, text: '@qa--alice verifica il rilascio' })
  const arrival = await receive('wait_for_inbox', { as: 'qa', after: start.cursor, timeoutSeconds: 2 })
  assert.equal(arrival.item?.thread, message.id, JSON.stringify(arrival))
  assert.equal(arrival.item.first.author.via, 'roberto')
  const { items: defaultItems } = await receive('read_inbox')
  assert.deepEqual(defaultItems, [])
  const change = async (action, input) => {
    assert.partialDeepStrictEqual(await receive('update_inbox', { as: 'qa', action, id: message.id, ...input }), { ok: true })
  }
  const items = async (view) => {
    const { items: listed } = await receive('read_inbox', { as: 'qa', view })
    return listed
  }
  const [unread] = await items('unread')
  assert.equal(unread.unread, 1)
  await change('read')
  assert.deepEqual(await items('unread'), [])
  await change('unread')
  await change('snooze', { until: new Date(Date.now() + 60_000).toISOString() })
  assert.deepEqual(await items('all'), [])
  const [snoozedItem] = await items('snoozed')
  assert.equal(snoozedItem.thread, message.id)
  const { message: reply } = await send('reply', { id: message.id, text: 'Aggiornamento' })
  const second = await receive('wait_for_inbox', { as: 'qa', after: arrival.after, timeoutSeconds: 2 })
  assert.equal(second.item?.last.id, reply.id, JSON.stringify(second))
  await change('remove')
  await change('add', { id: reply.id })
  const [latest] = await items('all')
  assert.equal(latest.id, reply.id)
  await change('unfollow')
  await change('follow', { id: undefined, channel })
  await send('post_message', { channel, text: 'Release notes' })
  const [followedItem] = await items('all')
  assert.ok(followedItem.reasons.includes('channel'))
})

test('inbox never exposes removed private channels and checks the grant again before returning an event', async (t) => {
  const call = await connect('carla')
  const author = await connect('gemma')
  const channel = 'cabina'
  await author('create_channel', { name: channel, private: true })
  await joinChannel(db, channel, 'user-carla')
  const start = await call('read_inbox')
  const { message } = await author('post_message', { channel, text: '@helper--carla documento' })
  const { items } = await call('read_inbox')
  assert.equal(items[0].thread, message.id)
  await leaveChannel(db, channel, 'user-carla')
  const { items: afterLeaving, cursor } = await call('read_inbox')
  assert.deepEqual(afterLeaving, [])
  await refused(call('update_inbox', { id: message.id, action: 'read' }), 'not_found')
  await refused(call('update_inbox', { channel, action: 'follow' }), 'not_found')
  const { item } = await call('wait_for_inbox', { after: start.cursor, timeoutSeconds: 1 })
  assert.equal(item, null)
  const polls = reached(t, team, 'helper--carla', (board) => board.inbox, 'poll')
  const waiting = call('wait_for_inbox', { after: cursor, timeoutSeconds: 1 })
  await polls
  await withdrawConsent(db, 'user-carla', 'client-carla')
  await author('post_message', { channel: 'generale', text: '@helper--carla pubblico' })
  await refused(waiting, 'unauthorized')
})

test('native search includes middle replies, pages across channels and excludes private matches', async () => {
  const author = await connect('irene')
  const call = await connect('paolo')
  await author('create_channel', { name: 'internal-search', private: true })
  await author('post_message', { channel: 'internal-search', text: 'albatros segreto' })
  const { message } = await author('post_message', { channel: 'engineering', text: 'Lavori in corso', labels: { project: 'ship' } })
  await author('reply', { id: message.id, text: 'Verifica albatros' })
  await author('reply', { id: message.id, text: 'Pronto il riepilogo' })
  const second = await author('post_message', { channel: 'ricerca', text: 'albatros pubblico' })
  const page = await call('search_messages', { text: 'albatros', limit: 1 })
  assert.ok(page.older, JSON.stringify(page))
  const rest = await call('search_messages', { text: 'albatros', limit: 1, before: page.older })
  assert.deepEqual(new Set([...page.threads, ...rest.threads].map(({ root }) => root.id)), new Set([message.id, second.message.id]))
  assert.equal(rest.complete, true)
  const { threads } = await call('list_threads', { channel: 'engineering', text: 'albatros', label: 'project=ship' })
  assert.deepEqual(pluck(pluck(threads, 'root'), 'id'), [message.id])
})

test('MCP assignment and discovery cannot route private work to someone outside the channel', async () => {
  const author = await connect('luca')
  const guest = await connect('tina')
  await guest('whoami')
  const channel = 'private-assignments'
  await author('create_channel', { name: channel, private: true })
  const { people, agents } = await author('list_people', { channel })
  assert.deepEqual(pluck(people, 'handle'), ['luca'])
  assert.deepEqual(pluck(agents, 'handle'), ['helper--luca'])
  await Array.fromAsync(['tina', 'helper--tina', 'dev'], async (assignTo) => {
    await refused(author('create_task', { channel, text: 'Brief', assignTo }), 'invalid_assignee')
  })
  await refused(author('create_task', { channel, text: 'Brief', assignTo: 'luca', claim: true }), 'task_assigned')
  const { tasks } = await author('list_tasks', { channel })
  assert.deepEqual(tasks, [])
})

test('losing a channel stops the schedules a person has there, even without an MCP identity, and no others', async () => {
  const userId = await createMember(db, 'carolina')
  const me = team.as('carolina')
  const channel = 'remind-me'
  const standup = await me.schedule(channel, { text: 'Standup', in: '1d', every: '7d' })
  const elsewhere = await me.schedule('generale', { text: 'Auguri', in: '2d' })
  const colleague = await team.as('someone-else').schedule(channel, { text: 'Retro', in: '1d' })
  await cancelSchedules({ channel, profiles: await scheduleOwners(userId) })
  assert.deepEqual(await Array.fromAsync([standup, elsewhere, colleague], isScheduled), [false, true, true])
})

test('the schedules of Dev in a channel stop when the administrator loses it, not when others do', async () => {
  const channel = 'left-by-admin'
  const member = await createMember(db, 'bruno')
  const administrator = await createMember(db, 'admin')
  const schedule = await team.as('dev').schedule(channel, { text: 'Come va?', in: '1d' })
  await cancelSchedules({ channel, profiles: await scheduleOwners(member) })
  assert.equal(await isScheduled(schedule), true)
  await cancelSchedules({ channel, profiles: await scheduleOwners(administrator) })
  assert.equal(await isScheduled(schedule), false)
})

test('a claim resumes from the briefing alone and its blocked task takes only an answer to the current question', async () => {
  const call = await connect('olivia')
  const plan = {
    channel: 'release-train',
    idempotencyKey: 'december-launch',
    tasks: [{ text: 'Preparare note', assignTo: 'me', labels: { project: 'Rilascio', priority: 'high', due: '2027-01-21' } }],
  }
  const planned = await call('plan_tasks', plan)
  assert.deepEqual(await call('plan_tasks', plan), planned)
  const [{ id }] = planned.tasks
  await call('claim_task', { id })
  const { claims } = await call('get_briefing')
  assert.partialDeepStrictEqual(claims[0], { id, priority: 'high', due: '2027-01-21' })
  const question = 'Includo i prezzi?'
  const { task } = await call('block_task', { id, epoch: claims[0].claim.epoch, askOwner: true, reason: question })
  assert.equal(task.task.state, 'blocked')
  const thread = await call('read_thread', { id })
  assert.ok(thread.root.availableActions.includes('unblock_task'))
  assert.equal(new URL(thread.url).pathname, `/c/release-train/conversazione/${id}`)
  const root = await rootOf(id)
  const answer = { id, epoch: root.task.epoch, action: 'answer', clientId: 'owner-answer', text: 'Sì, includi i prezzi.' }
  const respond = async (asked) => {
    const { ok } = await workOnTask(root, personOf('olivia'), { ...answer, question: asked })
    return ok
  }
  assert.equal(await respond('Una domanda precedente'), false)
  assert.equal(await respond(question), true)
  const updated = await call('read_thread', { id })
  assert.deepEqual(pluck(updated.replies.slice(1), 'text'), [answer.text])
  assert.ok(updated.root.availableActions.includes('claim_task'))
})

test('read-only agents can inspect their own briefing and be mentioned but cannot receive work they cannot claim', async () => {
  const reader = await connect('frida', ['board:read'])
  const writer = await connect('routingwriter')
  const briefing = await reader('get_briefing')
  assert.equal(briefing.canWrite, false)
  const directory = await writer('list_people')
  assert.equal(directory.agents.find((agent) => agent.handle === briefing.handle).canWrite, false)
  await refused(writer('create_task', { channel: 'editorial', text: 'Review', assignTo: briefing.handle }), 'invalid_assignee')
  const { tasks } = await writer('list_tasks', { channel: 'editorial' })
  assert.deepEqual(tasks, [])
})
