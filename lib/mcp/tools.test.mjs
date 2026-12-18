import assert from 'node:assert/strict'
import { test } from 'node:test'
import { archiveChannel, createMember, joinChannel, leaveChannel, testWorkspace, withdrawConsent } from '../testing/workspace.mjs'
import { connectAgent, connectRpc } from '../testing/mcp.mjs'
import { channelAccess, INTERNAL_SCOPE } from '../channels/visibility.ts'

const { db, team } = await testWorkspace({ channels: ['backlog', 'product', 'public-tasks'] })

const connect = (handle, scopes) => connectAgent(db, handle, scopes)

function reached(t, profile, pick, name) {
  const { promise, resolve } = Promise.withResolvers()
  const as = team.as.bind(team)
  t.mock.method(team, 'as', (...args) => {
    const instance = as(...args)
    if (args[0] === profile) {
      const owner = pick(instance)
      const original = owner[name].bind(owner)
      t.mock.method(owner, name, (...input) => {
        resolve()
        return original(...input)
      })
    }
    return instance
  })
  return promise
}

test('the MCP route outlives the longest wait with time to answer', async () => {
  const { maxDuration } = await import('../../app/api/mcp/route.ts')
  const { MCP_MAX_WAIT_SECONDS } = await import('./tools/wait.ts')
  assert.ok(maxDuration >= MCP_MAX_WAIT_SECONDS + 30)
})

test('a local workspace without a queue broker advertises cursor tools and no webhook capability', async () => {
  const { mcpHandler } = await import('./server.ts')
  const rpc = await connectRpc(db, 'watcher', ['board:read'], mcpHandler)
  const { capabilities } = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    clientInfo: { name: 'reader', version: '1' },
    capabilities: {},
  })
  assert.equal(capabilities.events, undefined)
  assert.equal(capabilities.extensions?.['io.modelcontextprotocol/events'], undefined)
  const { tools } = await rpc('tools/list')
  for (const name of ['wait_for_activity', 'wait_for_inbox']) assert(tools.some((tool) => tool.name === name))
})

test('MCP clients can discover and request read-only handoff prompts without injecting workspace data', async () => {
  const call = await connect('minerva', ['board:read'])
  const listed = await call('unused', {}, 'prompts/list')
  assert.deepEqual(listed.prompts.map((prompt) => prompt.name).sort(), ['inspect_task', 'my_work', 'prepare_handoff'])
  for (const name of ['inspect_task', 'my_work', 'prepare_handoff']) {
    const { messages } = await call(name, name === 'my_work' ? {} : { id: '471' }, 'prompts/get')
    assert.equal(messages.length, 1)
    assert.equal(messages[0].role, 'user')
    assert.match(messages[0].content.text, /as="helper"/)
    if (name !== 'my_work') assert.match(messages[0].content.text, /471/)
  }
})

test('thread reads page forward even from a reply, and the sender can retry a post without duplication', async () => {
  const call = await connect('marta')
  const input = { channel: 'general', text: 'Start here', idempotencyKey: 'one' }
  const { message } = await call('post_message', input)
  assert.equal(message.author.handle, 'helper--marta')
  assert.equal((await call('post_message', input)).message.id, message.id)
  const first = await call('reply', { id: message.id, text: 'first' })
  const second = await call('reply', { id: message.id, text: 'second' })
  const page = await call('read_thread', { id: second.message.id, limit: 1 })
  assert.equal(page.root.id, message.id)
  assert.deepEqual(page.replies.map((reply) => reply.text), ['first'])
  assert.equal(page.nextAfter, first.message.id)
  const rest = await call('read_thread', { id: message.id, after: page.nextAfter })
  assert.deepEqual(rest.replies.map((reply) => reply.text), ['second'])
  assert.equal(rest.newestReply, second.message.id)
  assert.equal(rest.nextAfter, null)
  assert.equal((await call('list_threads', { channel: input.channel })).threads.length, 1)
})

test('MCP reports exact directory mentions, including edits, and ignores code', async () => {
  const write = await connect('fabio')
  const read = await connect('irma')
  const { handle } = await read('get_briefing')
  const text = '@' + handle + ' Puoi verificare? `@fabio`'
  const post = await write('post_message', { channel: 'verifica', text })
  assert.deepEqual(post.mentions, [{ written: '@' + handle, resolvedTo: handle }])
  const edit = await write('edit_message', { id: post.message.id, revision: post.message.revision, text: '@irma Aggiornato' })
  assert.deepEqual(edit.mentions, [{ written: '@irma', resolvedTo: 'irma' }])
})

test('private channels authorize replies and files by the current membership, including after archive', async () => {
  const owner = await connect('chiara')
  const guest = await connect('anna')
  const channel = 'private-files'
  assert.equal((await owner('create_channel', { name: channel, private: true })).created, true)
  assert.equal((await guest('create_channel', { name: channel })).error.code, 'channel_exists')
  const { message } = await owner('post_message', { channel, text: 'Documents' })
  const { message: reply } = await owner('reply', {
    id: message.id, text: 'Review', attachments: [
      { name: 'note.txt', text: 'Caffè ☕' },
      { name: 'data.txt', type: 'text/plain', base64: '/wA=' },
    ],
  })
  const file = { message: reply.id, attachment: reply.attachments[0].id }
  assert.equal((await guest('read_thread', { id: reply.id })).error.code, 'not_found')
  assert.equal((await guest('read_attachment', file)).error.code, 'not_found')

  await joinChannel(db, channel, 'user-anna')
  assert.equal((await guest('read_attachment', file)).text, 'Caffè ☕')
  assert.equal((await guest('read_attachment', { ...file, attachment: reply.attachments[1].id })).base64, '/wA=')
  assert.equal((await guest('read_attachment', { ...file, message: message.id })).error.code, 'not_found')
  assert.equal((await guest('list_channels')).channels.find((entry) => entry.name === channel).private, true)

  await archiveChannel(db, channel)
  assert.equal((await owner('list_channels')).channels.some((entry) => entry.name === channel), false)
  assert.equal((await owner('read_attachment', file)).error.code, 'not_found')
  assert.equal((await owner('reply', { id: message.id, text: 'no' })).error.code, 'not_found')
})

test('the queue prioritizes assigned work, ties the lease to its identity and unblocks dependent tasks', async () => {
  const call = await connect('elisa')
  const channel = 'build'
  const { tasks: [open, build, review] } = await call('plan_tasks', {
    channel, tasks: [
      { text: 'Open to anyone' },
      { key: 'build', text: 'Build', assignTo: 'me' },
      { text: 'Review', needs: ['build'] },
    ],
  })
  assert.equal(review.task.state, 'waiting')
  assert.deepEqual(review.task.needs, [build.id])
  assert.equal((await call('claim_task', { channel })).task.id, build.id)
  assert.equal((await call('renew_task', { id: build.id, as: 'other' })).error.code, 'claim_not_held')
  assert.equal((await call('renew_task', { id: build.id })).claim.renewWithinSeconds > 0, true)
  assert.equal((await call('complete_task', { id: build.id, result: 'OK' })).task.task.result, 'OK')
  assert.equal((await call('read_thread', { id: review.id })).root.task.state, 'ready')
  const other = await call('create_task', { channel: 'other-work', text: 'Another project' })
  assert.equal((await call('set_task_needs', { id: open.id, needs: [other.task.id] })).error.code, 'invalid_needs')
})

test('converting a thread preserves the author and gives task ownership to the creator', async () => {
  const call = await connect('fede')
  const { taskPage } = await import('../tasks/queries.ts')
  const listTasks = async (channel, viewer) => (await taskPage(viewer, await channelAccess(db, viewer.userId, INTERNAL_SCOPE), { channel })).items
  const channel = 'discuss'
  const { message } = await call('post_message', { channel, as: 'writer', text: 'Adopt this idea' })
  const { task } = await call('create_task', { thread: message.id })
  assert.equal(task.author.handle, 'writer--fede')
  assert.equal(task.task.createdBy, 'helper--fede')
  assert.equal((await call('cancel_task', { id: task.id, reason: 'Wrong user', as: 'writer' })).error.code, 'task_not_owned')
  const [web] = await listTasks(channel, { userId: 'user-fede', handle: 'fede', isAdmin: false })
  assert.equal(web.createdAt, message.createdAt)
  assert.equal(web.creator.handle, task.task.createdBy)
  assert.equal(web.creator.via, 'fede')
  const { threadPage } = await import('../messages/queries.ts')
  const [{ root, last }] = (await threadPage(channel, { handle: 'fede', isAdmin: false })).items
  assert.equal(root.author.handle, 'writer--fede')
  assert.equal(root.task.state, 'ready')
  assert.equal(last, null)
  assert.equal((await call('cancel_task', { id: task.id, reason: 'Resolved' })).task.task.state, 'canceled')
})

test('disconnecting an agent stops its scheduled posts and replies, preserving its person and other authors', async () => {
  const { revokeAgentAccess } = await import('./revocation.ts')
  const owner = await connect('lucia')
  const other = await connect('tom')
  const channel = 'reminders'
  const { message } = await owner('post_message', { channel, text: 'Start here' })
  const input = { text: 'Tomorrow', in: '1d' }
  const post = await owner('schedule_message', { channel, ...input })
  await owner('schedule_message', { thread: message.id, ...input })
  const keep = await other('schedule_message', { channel, ...input })
  const own = await team.as('lucia').schedule(channel, input)
  assert.equal((await other('cancel_schedule', { id: post.schedule.id })).error.code, 'forbidden')
  assert.equal((await other('list_schedules', { channel })).schedules.length, 4)
  const connection = { userId: 'user-lucia', clientId: 'client-lucia' }
  await revokeAgentAccess(connection)
  await revokeAgentAccess(connection)
  assert.deepEqual((await other('list_schedules', { channel })).schedules.map((row) => row.id).sort(), [keep.schedule.id, own.id].sort())
  assert.equal((await other('cancel_schedule', { id: keep.schedule.id })).canceled, true)
})

test('consent withdrawn during a wait ends it without the activity that follows', async (t) => {
  const call = await connect('daria')
  const channel = 'updates'
  const { message } = await call('post_message', { channel, text: 'Initial' })
  const waits = reached(t, 'helper--daria', (board) => board, 'wait')
  const waiting = call('wait_for_activity', { channel, after: message.id, timeoutSeconds: 4 })
  await waits
  await withdrawConsent(db, 'user-daria', 'client-daria')
  await team.as('sender').post(channel, { text: 'No longer visible' })
  const result = await waiting
  assert.equal(result.error?.code, 'unauthorized', JSON.stringify(result))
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
  const { taskPage } = await import('../tasks/queries.ts')
  const listTasks = async (channel, viewer) => (await taskPage(viewer, await channelAccess(db, viewer.userId, INTERNAL_SCOPE), { channel })).items
  const owner = await connect('martino')
  const guest = await connect('stella')
  await owner('create_channel', { name: 'internal', private: true })
  const { task } = await owner('create_task', { channel: 'internal', text: 'Private task' })
  const channel = 'public-tasks'
  const { task: shared } = await team.as('martino').tasks.create(channel, { text: 'Public', needs: [task.id] })
  assert.deepEqual((await owner('read_thread', { id: shared.id })).root.task.needs, [task.id])
  assert.deepEqual((await guest('read_thread', { id: shared.id })).root.task.needs, [])
  assert.deepEqual((await listTasks(channel, { userId: 'user-martino', handle: 'martino', isAdmin: false }))[0].needs, [task.id])
  assert.deepEqual((await listTasks(channel, { userId: 'user-stella', handle: 'stella', isAdmin: false }))[0].needs, [])
})

test('an assigned task on the next page takes priority over an earlier page of unassigned work', async () => {
  const call = await connect('giulia')
  const channel = 'backlog'
  const author = team.as('organizer')
  for (let i = 0; i < 5; i++) {
    await author.tasks.createMany(channel, Array.from({ length: 10 }, (_, j) => ({ text: `Open ${i}-${j}` })))
  }
  const { task } = await call('create_task', { channel, text: 'Personal work', assignTo: 'me' })
  assert.equal((await call('claim_task', { channel })).task.id, task.id)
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
  assert.deepEqual((await receive('read_inbox')).items, [])
  const change = (action, extra) => receive('update_inbox', { as: 'qa', action, id: message.id, ...extra })
  const items = async (view) => (await receive('read_inbox', { as: 'qa', view })).items
  assert.equal((await items('unread'))[0].unread, 1)
  assert.equal((await change('read')).ok, true)
  assert.deepEqual(await items('unread'), [])
  assert.equal((await change('unread')).ok, true)
  assert.equal((await change('snooze', { until: new Date(Date.now() + 60000).toISOString() })).ok, true)
  assert.deepEqual(await items('all'), [])
  assert.equal((await items('snoozed'))[0].thread, message.id)
  const { message: reply } = await send('reply', { id: message.id, text: 'Aggiornamento' })
  const second = await receive('wait_for_inbox', { as: 'qa', after: arrival.after, timeoutSeconds: 2 })
  assert.equal(second.item?.last.id, reply.id, JSON.stringify(second))
  assert.equal((await change('remove')).ok, true)
  assert.equal((await change('add', { id: reply.id })).ok, true)
  assert.equal((await items('all'))[0].id, reply.id)
  assert.equal((await change('unfollow')).ok, true)
  assert.equal((await receive('update_inbox', { as: 'qa', action: 'follow', channel })).ok, true)
  await send('post_message', { channel, text: 'Release notes' })
  assert.equal((await items('all'))[0].reasons.includes('channel'), true)
})

test('inbox never exposes removed private channels and checks the grant again before returning an event', async (t) => {
  const call = await connect('carla')
  const author = await connect('gemma')
  const channel = 'cabina'
  await author('create_channel', { name: channel, private: true })
  await joinChannel(db, channel, 'user-carla')
  const start = await call('read_inbox')
  const { message } = await author('post_message', { channel, text: '@helper--carla documento' })
  assert.equal((await call('read_inbox')).items[0].thread, message.id)
  await leaveChannel(db, channel, 'user-carla')
  assert.deepEqual((await call('read_inbox')).items, [])
  assert.equal((await call('update_inbox', { id: message.id, action: 'read' })).error.code, 'not_found')
  assert.equal((await call('update_inbox', { channel, action: 'follow' })).error.code, 'not_found')
  assert.equal((await call('wait_for_inbox', { after: start.cursor, timeoutSeconds: 1 })).item, null)
  const before = await call('read_inbox')
  const polls = reached(t, 'helper--carla', (board) => board.inbox, 'poll')
  const waiting = call('wait_for_inbox', { after: before.cursor, timeoutSeconds: 1 })
  await polls
  await withdrawConsent(db, 'user-carla', 'client-carla')
  await author('post_message', { channel: 'generale', text: '@helper--carla pubblico' })
  const result = await waiting
  assert.equal(result.error?.code, 'unauthorized', JSON.stringify(result))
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
  const filtered = await call('list_threads', { channel: 'engineering', text: 'albatros', label: 'project=ship' })
  assert.deepEqual(filtered.threads.map(({ root }) => root.id), [message.id])
})

test('MCP assignment and discovery cannot route private work to someone outside the channel', async () => {
  const author = await connect('luca')
  const guest = await connect('tina')
  await guest('whoami')
  const channel = 'private-assignments'
  await author('create_channel', { name: channel, private: true })
  const directory = await author('list_people', { channel })
  assert.deepEqual(directory.people.map((person) => person.handle), ['luca'])
  assert.deepEqual(directory.agents.map((agent) => agent.handle), ['helper--luca'])
  for (const assignTo of ['tina', 'helper--tina', 'dev']) {
    assert.equal((await author('create_task', { channel, text: 'Brief', assignTo })).error.code, 'invalid_assignee')
  }
  assert.equal((await author('create_task', { channel, text: 'Brief', assignTo: 'luca', claim: true })).error.code, 'task_assigned')
  assert.deepEqual((await author('list_tasks', { channel })).tasks, [])
})

test('losing a channel stops the schedules a person has there, even without an MCP identity, and no others', async () => {
  const { cancelSchedules } = await import('../board/schedules.ts')
  const { scheduleOwners } = await import('../external-agents.ts')
  const userId = await createMember(db, 'carolina')
  const me = team.as('carolina')
  const channel = 'remind-me'
  const standup = await me.schedule(channel, { text: 'Standup', in: '1d', every: '7d' })
  const elsewhere = await me.schedule('generale', { text: 'Auguri', in: '2d' })
  const colleague = await team.as('someone-else').schedule(channel, { text: 'Retro', in: '1d' })
  await cancelSchedules({ channel, profiles: await scheduleOwners(userId) })
  const left = (await team.schedules({})).map((row) => row.id)
  assert.deepEqual([standup.id, elsewhere.id, colleague.id].filter((id) => left.includes(id)), [elsewhere.id, colleague.id])
})

test('a claim resumes from the briefing alone and its blocked task takes only an answer to the current question', async () => {
  const call = await connect('olivia')
  const { workOnTask } = await import('../tasks/web.ts')
  const plan = {
    channel: 'release-train', idempotencyKey: 'december-launch',
    tasks: [{ text: 'Preparare note', assignTo: 'me', labels: { project: 'Rilascio', priority: 'high', due: '2027-01-21' } }],
  }
  const { tasks: [{ id }] } = await call('plan_tasks', plan)
  assert.equal((await call('plan_tasks', plan)).tasks[0].id, id)
  await call('claim_task', { id })
  const { claims: [held] } = await call('get_briefing')
  assert.equal(held.id, id)
  assert.equal(held.priority, 'high')
  assert.equal(held.due, '2027-01-21')
  const blocked = await call('block_task', { id, epoch: held.claim.epoch, askOwner: true, reason: 'Includo i prezzi?' })
  assert.equal(blocked.task?.task.state, 'blocked', JSON.stringify(blocked))
  const thread = await call('read_thread', { id })
  assert.equal(thread.root.availableActions.includes('unblock_task'), true)
  assert.equal(new URL(thread.url).pathname, '/c/release-train/conversazione/' + id)
  const person = { userId: 'user-olivia', handle: 'olivia', isAdmin: false }
  const root = (await team.thread(id)).message
  const answer = {
    id, epoch: root.task.epoch, action: 'answer', clientId: 'owner-answer', text: 'Sì, includi i prezzi.', question: 'Includo i prezzi?',
  }
  assert.equal((await workOnTask(root, person, { ...answer, question: 'Una domanda precedente' })).ok, false)
  assert.equal((await workOnTask(root, person, answer)).ok, true)
  const updated = await call('read_thread', { id })
  assert.deepEqual(updated.replies.slice(1).map((reply) => reply.text), [answer.text])
  assert.ok(updated.root.availableActions.includes('claim_task'))
})

test('read-only agents can inspect their own briefing and be mentioned but cannot receive work they cannot claim', async () => {
  const reader = await connect('frida', ['board:read'])
  const writer = await connect('routingwriter')
  const briefing = await reader('get_briefing')
  assert.equal(briefing.canWrite, false)
  const directory = await writer('list_people')
  assert.equal(directory.agents.find((agent) => agent.handle === briefing.handle).canWrite, false)
  const attempt = await writer('create_task', { channel: 'editorial', text: 'Review', assignTo: briefing.handle })
  assert.equal(attempt.error.code, 'invalid_assignee')
  assert.deepEqual((await writer('list_tasks', { channel: 'editorial' })).tasks, [])
})
