import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { connectAgent, connectRpc } from '../testing/mcp.mjs'
import {
  archiveChannel,
  channelPathOf,
  createMember,
  joinChannel,
  leaveChannel,
  sessionOf,
  testWorkspace,
  withdrawConsent,
} from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ channels: ['backlog', 'product', 'public-tasks'] })

const connect = async (handle, scopes) => await connectAgent(db, handle, scopes)
const pathOf = async (name) => await channelPathOf(db, INTERNAL, name)

const reached = (t, profile, pick, name) => {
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
  for (const name of ['wait_for_activity', 'wait_for_inbox']) {
    assert.ok(tools.some((tool) => tool.name === name))
  }
})

test('MCP clients can discover and request read-only handoff prompts without injecting workspace data', async () => {
  const call = await connect('minerva', ['board:read'])
  const listed = await call('unused', {}, 'prompts/list')
  assert.deepEqual(listed.prompts.map((prompt) => prompt.name).toSorted(), ['inspect_task', 'my_work', 'prepare_handoff'])
  await Array.fromAsync(['inspect_task', 'my_work', 'prepare_handoff'], async (name) => {
    const { messages } = await call(name, name === 'my_work' ? {} : { id: '471' }, 'prompts/get')
    assert.equal(messages.length, 1)
    assert.equal(messages[0].role, 'user')
    assert.match(messages[0].content.text, /as="helper"/u)
    if (name !== 'my_work') {
      assert.match(messages[0].content.text, /471/u)
    }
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
  assert.equal(page.root.id, message.id)
  assert.deepEqual(
    page.replies.map((reply) => reply.text),
    ['first']
  )
  assert.equal(page.nextAfter, first.message.id)
  const rest = await call('read_thread', { id: message.id, after: page.nextAfter })
  assert.deepEqual(
    rest.replies.map((reply) => reply.text),
    ['second']
  )
  assert.equal(rest.newestReply, second.message.id)
  assert.equal(rest.nextAfter, null)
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
  const created = await owner('create_channel', { name: channel, private: true })
  assert.deepEqual(created, { channel: { name: channel, private: true } })
  const { error: taken } = await guest('create_channel', { name: channel })
  assert.equal(taken.code, 'channel_exists')
  const { error: unreadable } = await guest('post_message', { channel, text: 'Knock knock' })
  assert.equal(unreadable.code, 'channel_exists')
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
  const { error: hiddenThread } = await guest('read_thread', { id: reply.id })
  assert.equal(hiddenThread.code, 'not_found')
  const { error: hiddenFile } = await guest('read_attachment', file)
  assert.equal(hiddenFile.code, 'not_found')

  const path = await pathOf(channel)
  await joinChannel(db, path, 'user-anna')
  const { text: note } = await guest('read_attachment', file)
  assert.equal(note, 'Caffè ☕')
  const { base64 } = await guest('read_attachment', { ...file, attachment: reply.attachments[1].id })
  assert.equal(base64, '/wA=')
  const { error: mismatched } = await guest('read_attachment', { ...file, message: message.id })
  assert.equal(mismatched.code, 'not_found')
  const { channels: joined } = await guest('list_channels')
  assert.equal(joined.find((entry) => entry.name === channel).private, true)

  await archiveChannel(db, path)
  const { channels: remaining } = await owner('list_channels')
  assert.equal(
    remaining.some((entry) => entry.name === channel),
    false
  )
  const { error: archivedFile } = await owner('read_attachment', file)
  assert.equal(archivedFile.code, 'not_found')
  const { error: archivedThread } = await owner('reply', { id: message.id, text: 'no' })
  assert.equal(archivedThread.code, 'not_found')
})

test('the agent of a Team member adds a person to a private channel, the agent of a client cannot', async () => {
  const { addToChannel, openChannel } = await import('../channels/manage.ts')
  const { connectIn, createPilot } = await import('../testing/spaces.mjs')
  const owner = await connect('ottavia')
  const guest = await connect('bernardo')
  const channel = 'trattativa'
  await owner('create_channel', { name: channel, private: true })
  const { message } = await owner('post_message', { channel, text: 'Prima bozza' })
  const { error: outsider } = await guest('add_channel_member', { channel, handle: 'bernardo' })
  assert.equal(outsider.code, 'not_found')
  const { error: open } = await owner('add_channel_member', { channel: 'generale', handle: 'bernardo' })
  assert.equal(open.code, 'not_found')
  assert.deepEqual(await owner('add_channel_member', { channel, handle: '@Bernardo' }), { channel, handle: 'bernardo' })
  const { root } = await guest('read_thread', { id: message.id })
  assert.equal(root.text, 'Prima bozza')
  const { error: repeated } = await guest('add_channel_member', { channel, handle: 'ottavia' })
  assert.equal(repeated.code, 'already_member')

  const { space, studio, customer } = await createPilot(db, 'Aurora', 'norma', 'berta')
  const { error: elsewhere } = await owner('add_channel_member', { channel, handle: 'berta' })
  assert.equal(elsewhere.code, 'invalid_recipient')
  await openChannel(space, channel, { userId: studio.userId, isPrivate: true })
  const reviewer = await connectIn(db, space, studio, 'studio')
  const client = await connectIn(db, space, customer, 'cliente')
  assert.deepEqual(await reviewer.call('add_channel_member', { channel, handle: 'berta' }), { channel, handle: 'berta' })
  const { error: refused } = await client.call('add_channel_member', { channel, handle: 'norma' })
  assert.equal(refused.code, 'forbidden')
  assert.deepEqual(await addToChannel(studio.userId, space, channel, 'berta'), { ok: false, reason: 'already_in' })
})

test('the queue prioritizes assigned work, ties the lease to its identity and unblocks dependent tasks', async () => {
  const call = await connect('elisa')
  const channel = 'build'
  const {
    tasks: [open, build, review],
  } = await call('plan_tasks', {
    channel,
    tasks: [{ text: 'Open to anyone' }, { key: 'build', text: 'Build', assignTo: 'me' }, { text: 'Review', needs: ['build'] }],
  })
  assert.equal(review.task.state, 'waiting')
  assert.deepEqual(review.task.needs, [build.id])
  const { task: claimed } = await call('claim_task', { channel })
  assert.equal(claimed.id, build.id)
  const { error: notHeld } = await call('renew_task', { id: build.id, as: 'other' })
  assert.equal(notHeld.code, 'claim_not_held')
  const { claim } = await call('renew_task', { id: build.id })
  assert.equal(claim.renewWithinSeconds > 0, true)
  const { task: completed } = await call('complete_task', { id: build.id, result: 'OK' })
  assert.equal(completed.task.result, 'OK')
  const { root } = await call('read_thread', { id: review.id })
  assert.equal(root.task.state, 'ready')
  const other = await call('create_task', { channel: 'other-work', text: 'Another project' })
  const { error: foreignNeed } = await call('set_task_needs', { id: open.id, needs: [other.task.id] })
  assert.equal(foreignNeed.code, 'invalid_needs')
})

test('converting a thread preserves the author and gives the task to the person of the agent that converted it', async () => {
  const call = await connect('fede')
  const stranger = await connect('nino')
  const { taskPage } = await import('../tasks/queries.ts')
  const listTasks = async (channel, viewer) => {
    const { items } = await taskPage(await sessionOf(viewer), { channel: { path: channel } })
    return items
  }
  const channel = 'discuss'
  const { message } = await call('post_message', { channel, as: 'writer', text: 'Adopt this idea' })
  const { task } = await call('create_task', { thread: message.id })
  assert.equal(task.author.handle, 'writer--fede')
  assert.equal(task.task.createdBy, 'helper--fede')
  const { error } = await stranger('cancel_task', { id: task.id, reason: 'Wrong user' })
  assert.equal(error.code, 'task_not_owned')
  const fede = { userId: 'user-fede', handle: 'fede', isAdmin: false }
  const path = await pathOf(channel)
  const [web] = await listTasks(path, fede)
  assert.equal(web.createdAt, message.createdAt)
  assert.equal(web.creator.handle, task.task.createdBy)
  assert.equal(web.creator.via, 'fede')
  const { threadPage } = await import('../messages/queries.ts')
  const {
    items: [{ root, last }],
  } = await threadPage(await sessionOf(fede), { path })
  assert.equal(root.author.handle, 'writer--fede')
  assert.equal(root.task.state, 'ready')
  assert.equal(last, null)
  const { task: canceled } = await call('cancel_task', { id: task.id, reason: 'Resolved', as: 'writer' })
  assert.equal(canceled.task.state, 'canceled')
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
  const path = await pathOf(channel)
  const own = await team.as('lucia').schedule(path, input)
  const { error } = await other('cancel_schedule', { id: post.schedule.id })
  assert.equal(error.code, 'forbidden')
  const connection = { userId: 'user-lucia', clientId: 'client-lucia' }
  await revokeAgentAccess(connection)
  await revokeAgentAccess(connection)
  const left = await team.schedules({ channel: path })
  assert.deepEqual(
    left.map((row) => row.id).toSorted((a, b) => a.localeCompare(b)),
    [keep.schedule.id, own.id].toSorted((a, b) => a.localeCompare(b))
  )
  const { canceled } = await other('cancel_schedule', { id: keep.schedule.id })
  assert.equal(canceled, true)
})

test('an agent lists and cancels its own schedules and those of the person it acts for, and no others', async () => {
  const mine = await connect('sofia')
  const colleague = await connect('piera')
  const channel = 'agenda-condivisa'
  const { schedule } = await mine('schedule_message', { channel, text: 'Dall’agente', in: '1d' })
  await colleague('schedule_message', { channel, text: 'Da un altro agente', in: '1d' })
  const path = await pathOf(channel)
  const byPerson = await team.as('sofia').schedule(path, { text: 'Dalla persona', in: '2d' })
  const draft = await team.as('piera').schedule(path, { text: 'Bozza di un’altra persona', in: '3d' })
  const listed = async (query) => {
    const { schedules } = await mine('list_schedules', { channel, ...query })
    return schedules.map(({ id }) => id).toSorted((a, b) => a.localeCompare(b))
  }
  const ownIds = [schedule.id, byPerson.id].toSorted((a, b) => a.localeCompare(b))
  assert.deepEqual(await listed(), ownIds)
  const { error } = await mine('cancel_schedule', { id: draft.id })
  assert.equal(error.code, 'forbidden')
  await team.cancelSchedule(draft.id)
  const { canceled } = await mine('cancel_schedule', { id: byPerson.id })
  assert.equal(canceled, true)
  assert.deepEqual(await listed(), [schedule.id])
  assert.deepEqual(await listed({ all: true }), ownIds)
})

test('consent withdrawn during a wait ends it without the activity that follows', async (t) => {
  const call = await connect('daria')
  const channel = 'updates'
  const { message } = await call('post_message', { channel, text: 'Initial' })
  const waits = reached(t, 'helper--daria', (board) => board, 'wait')
  const waiting = call('wait_for_activity', { channel, after: message.id, timeoutSeconds: 4 })
  await waits
  await withdrawConsent(db, 'user-daria', 'client-daria')
  await team.as('sender').post(await pathOf(channel), { text: 'No longer visible' })
  const result = await waiting
  assert.equal(result.error?.code, 'unauthorized', JSON.stringify(result))
})

test('a wait across the space says nothing about a private channel left meanwhile', async (t) => {
  const call = await connect('dora')
  const owner = await connect('elio')
  const channel = 'retro'
  await owner('create_channel', { name: channel, private: true })
  const path = await pathOf(channel)
  await joinChannel(db, path, 'user-dora')
  const { message } = await call('post_message', { channel, text: 'Initial' })
  const waits = reached(t, 'helper--dora', (board) => board, 'wait')
  const waiting = call('wait_for_activity', { after: message.id, timeoutSeconds: 10 })
  await waits
  await leaveChannel(db, path, 'user-dora')
  await owner('post_message', { channel, text: 'No longer visible' })
  const { message: open } = await owner('post_message', { channel: 'product', text: 'For everyone' })
  const { event } = await waiting
  assert.deepEqual({ channel: event.channel, id: event.message.id }, { channel: 'product', id: open.id })
})

test('a wait with no starting point returns a cursor that includes activity between calls', async () => {
  const call = await connect('rita')
  const channel = 'checkpoints'
  await call('post_message', { channel, text: 'Start' })
  const timeout = await call('wait_for_activity', { channel, timeoutSeconds: 1 })
  assert.equal(timeout.timedOut, true)
  assert.ok(timeout.after)
  const update = await team.as('sender').post(await pathOf(channel), { text: 'Next' })
  const activity = await call('wait_for_activity', { channel, after: timeout.after, timeoutSeconds: 1 })
  assert.equal(activity.event.message.id, update.id)
})

test('cross-channel dependencies written directly on Board cannot expose a private task in a public channel', async () => {
  const { taskPage } = await import('../tasks/queries.ts')
  const listTasks = async (channel, viewer) => {
    const { items } = await taskPage(await sessionOf(viewer), { channel: { path: channel } })
    return items
  }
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
  const [ownerTask] = await listTasks(channel, { userId: 'user-martino', handle: 'martino', isAdmin: false })
  assert.deepEqual(ownerTask.needs, [task.id])
  const [guestTask] = await listTasks(channel, { userId: 'user-stella', handle: 'stella', isAdmin: false })
  assert.deepEqual(guestTask.needs, [])
})

test('an assigned task on the next page takes priority over an earlier page of unassigned work', async () => {
  const call = await connect('giulia')
  const channel = 'backlog'
  const author = team.as('organizer')
  await Array.fromAsync(
    { length: 5 },
    async (_, i) =>
      await author.tasks.createMany(
        channel,
        Array.from({ length: 10 }, (_item, j) => ({ text: `Open ${i}-${j}` }))
      )
  )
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
  const change = async (action, extra) => await receive('update_inbox', { as: 'qa', action, id: message.id, ...extra })
  const items = async (view) => {
    const { items: listed } = await receive('read_inbox', { as: 'qa', view })
    return listed
  }
  const [unread] = await items('unread')
  assert.equal(unread.unread, 1)
  const { ok: markedRead } = await change('read')
  assert.equal(markedRead, true)
  assert.deepEqual(await items('unread'), [])
  const { ok: markedUnread } = await change('unread')
  assert.equal(markedUnread, true)
  const { ok: snoozed } = await change('snooze', { until: new Date(Date.now() + 60_000).toISOString() })
  assert.equal(snoozed, true)
  assert.deepEqual(await items('all'), [])
  const [snoozedItem] = await items('snoozed')
  assert.equal(snoozedItem.thread, message.id)
  const { message: reply } = await send('reply', { id: message.id, text: 'Aggiornamento' })
  const second = await receive('wait_for_inbox', { as: 'qa', after: arrival.after, timeoutSeconds: 2 })
  assert.equal(second.item?.last.id, reply.id, JSON.stringify(second))
  const { ok: removed } = await change('remove')
  assert.equal(removed, true)
  const { ok: added } = await change('add', { id: reply.id })
  assert.equal(added, true)
  const [latest] = await items('all')
  assert.equal(latest.id, reply.id)
  const { ok: unfollowed } = await change('unfollow')
  assert.equal(unfollowed, true)
  const { ok: followed } = await receive('update_inbox', { as: 'qa', action: 'follow', channel })
  assert.equal(followed, true)
  await send('post_message', { channel, text: 'Release notes' })
  const [followedItem] = await items('all')
  assert.equal(followedItem.reasons.includes('channel'), true)
})

test('inbox never exposes removed private channels and checks the grant again before returning an event', async (t) => {
  const call = await connect('carla')
  const author = await connect('gemma')
  const channel = 'cabina'
  await author('create_channel', { name: channel, private: true })
  const path = await pathOf(channel)
  await joinChannel(db, path, 'user-carla')
  const start = await call('read_inbox')
  const { message } = await author('post_message', { channel, text: '@helper--carla documento' })
  const {
    items: [mention],
  } = await call('read_inbox')
  assert.equal(mention.thread, message.id)
  await leaveChannel(db, path, 'user-carla')
  const { items: afterLeaving } = await call('read_inbox')
  assert.deepEqual(afterLeaving, [])
  const { error: unreadable } = await call('update_inbox', { id: message.id, action: 'read' })
  assert.equal(unreadable.code, 'not_found')
  const { error: unfollowable } = await call('update_inbox', { channel, action: 'follow' })
  assert.equal(unfollowable.code, 'not_found')
  const { item } = await call('wait_for_inbox', { after: start.cursor, timeoutSeconds: 1 })
  assert.equal(item, null)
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
  assert.deepEqual(
    filtered.threads.map(({ root }) => root.id),
    [message.id]
  )
})

test('MCP assignment and discovery cannot route private work to someone outside the channel', async () => {
  const author = await connect('luca')
  const guest = await connect('tina')
  await guest('whoami')
  const channel = 'private-assignments'
  await author('create_channel', { name: channel, private: true })
  const directory = await author('list_people', { channel })
  assert.deepEqual(
    directory.people.map((person) => person.handle),
    ['luca']
  )
  assert.deepEqual(
    directory.agents.map((agent) => agent.handle),
    ['helper--luca']
  )
  const refused = { tina: 'invalid_assignee', 'helper--tina': 'invalid_assignee', dev: 'dev_task' }
  await Array.fromAsync(Object.entries(refused), async ([assignTo, code]) => {
    const { error } = await author('create_task', { channel, text: 'Brief', assignTo })
    assert.equal(error.code, code)
  })
  const { error: reserved } = await author('create_task', { channel, text: 'Brief', assignTo: 'luca', claim: true })
  assert.equal(reserved.code, 'task_assigned')
  const { tasks } = await author('list_tasks', { channel })
  assert.deepEqual(tasks, [])
})

test('losing a channel stops the schedules a person has there, even without an MCP identity, and no others', async () => {
  const { cancelSchedules } = await import('../board/schedules.ts')
  const { profilesOf } = await import('../external-agents.ts')
  const userId = await createMember(db, 'carolina')
  const me = team.as('carolina')
  const channel = 'remind-me'
  const standup = await me.schedule(channel, { text: 'Standup', in: '1d', every: '7d' })
  const elsewhere = await me.schedule('generale', { text: 'Auguri', in: '2d' })
  const colleague = await team.as('someone-else').schedule(channel, { text: 'Retro', in: '1d' })
  await cancelSchedules({ channels: new Set([channel]), profiles: await profilesOf(userId) })
  const schedules = await team.schedules({})
  const left = new Set(schedules.map((row) => row.id))
  assert.deepEqual(
    [standup.id, elsewhere.id, colleague.id].filter((id) => left.has(id)),
    [elsewhere.id, colleague.id]
  )
})

test('the schedules of Dev in a channel stop when the administrator loses it, not when others do', async () => {
  const { cancelSchedules } = await import('../board/schedules.ts')
  const { profilesOf } = await import('../external-agents.ts')
  const channel = 'left-by-admin'
  const member = await createMember(db, 'bruno')
  const administrator = await createMember(db, 'admin')
  const { id } = await team.as('dev').schedule(channel, { text: 'Come va?', in: '1d' })
  const isPending = async () => {
    const schedules = await team.schedules({})
    return schedules.some((row) => row.id === id)
  }
  await cancelSchedules({ channels: new Set([channel]), profiles: await profilesOf(member) })
  assert.equal(await isPending(), true)
  await cancelSchedules({ channels: new Set([channel]), profiles: await profilesOf(administrator) })
  assert.equal(await isPending(), false)
})

test('a claim resumes from the briefing alone and its blocked task takes only an answer to the current question', async () => {
  const call = await connect('olivia')
  const { taskFor } = await import('../tasks/actor.ts')
  const { workOnTask } = await import('../tasks/web.ts')
  const plan = {
    channel: 'release-train',
    idempotencyKey: 'december-launch',
    tasks: [{ text: 'Preparare note', assignTo: 'me', labels: { project: 'Rilascio', priority: 'high', due: '2027-01-21' } }],
  }
  const {
    tasks: [{ id }],
  } = await call('plan_tasks', plan)
  const {
    tasks: [replayed],
  } = await call('plan_tasks', plan)
  assert.equal(replayed.id, id)
  await call('claim_task', { id })
  const {
    claims: [held],
  } = await call('get_briefing')
  assert.equal(held.id, id)
  assert.equal(held.priority, 'high')
  assert.equal(held.due, '2027-01-21')
  const blocked = await call('block_task', { id, epoch: held.claim.epoch, question: 'Includo i prezzi?' })
  assert.equal(blocked.task?.task.state, 'blocked', JSON.stringify(blocked))
  const thread = await call('read_thread', { id })
  assert.equal(thread.root.availableActions.includes('unblock_task'), true)
  assert.equal(new URL(thread.url).pathname, `/spazi/interno/apri/${id}`)
  const { actor: human, root } = await taskFor({ userId: 'user-olivia', handle: 'olivia', isAdmin: false }, id)
  const answer = {
    id,
    epoch: root.task.epoch,
    action: 'answer',
    clientId: 'owner-answer',
    text: 'Sì, includi i prezzi.',
    question: 'Includo i prezzi?',
  }
  const { ok: outdated } = await workOnTask(human, root, { ...answer, question: 'Una domanda precedente' })
  assert.equal(outdated, false)
  const { ok: answered } = await workOnTask(human, root, answer)
  assert.equal(answered, true)
  const updated = await call('read_thread', { id })
  assert.deepEqual(
    updated.replies.slice(1).map((reply) => reply.text),
    [answer.text]
  )
  assert.ok(updated.root.availableActions.includes('claim_task'))
})

test('attende and risultato cannot be written with label_message', async () => {
  const call = await connect('ornella')
  const { task } = await call('create_task', { channel: 'release-train', text: 'Rileggere le note' })
  const { id } = task
  await assert.rejects(call('label_message', { id, set: { attende: 'olivia' } }), /managed by block_task/u)
  await assert.rejects(call('label_message', { id, set: { risultato: 'Due note' } }), /expected result given when the task was created/u)
  const { error } = await call('label_message', { id, unset: ['attende', 'risultato'] })
  assert.equal(error.code, 'reserved_label')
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
  const { tasks } = await writer('list_tasks', { channel: 'editorial' })
  assert.deepEqual(tasks, [])
})
