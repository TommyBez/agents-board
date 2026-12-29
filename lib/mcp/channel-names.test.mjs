import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { addClient, connectIn, createPilot } from '../testing/spaces.mjs'
import { channelPathOf, createMember, joinChannel, makePrivate, registerChannel, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()

const PATH = /\/[a-f0-9]{8}\b|s-[a-f0-9]{24}/u
const withoutLinks = (answer) =>
  JSON.stringify(answer, (key, value) => (key === 'url' || (key === 'space' && typeof value === 'string') ? undefined : value))

const connect = async (space, person, name) => {
  const connection = await connectIn(db, space, person, name)
  const used = new Set()
  const call = async (tool, args) => {
    used.add(tool)
    const answer = await connection.call(tool, args)
    assert.doesNotMatch(withoutLinks(answer), PATH, tool)
    return answer
  }
  return { ...connection, call, used }
}

const interno = { id: INTERNAL }
const colleague = async (handle, options) => ({ userId: await createMember(db, handle, options), handle })

const openPrivate = async (space, path, name, members) => {
  await registerChannel(db, { path, name, spaceId: space.id })
  await makePrivate(db, path, members[0].userId)
  await Promise.all(
    members.map(async ({ userId }) => {
      await joinChannel(db, path, userId)
    })
  )
}

const aurora = await createPilot(db)
const boreale = await createPilot(db, 'Boreale', 'mario', 'alba')
const luca = await colleague('luca')
const ines = await colleague('ines', { manager: true })

const places = [
  {
    name: 'Interno',
    path: 'generale/0a1b2c3d',
    space: interno,
    author: await connect(interno, luca, 'penna'),
    worker: await connect(interno, ines, 'lente'),
    thread: (id) => `/spazi/interno/apri/${id}`,
  },
  {
    name: 'Aurora',
    path: `${aurora.path}/1a2b3c4d`,
    space: aurora.space,
    author: await connect(aurora.space, aurora.customer, 'penna'),
    worker: await connect(aurora.space, aurora.studio, 'lente'),
    thread: (id) => `/spazi/${aurora.path}/apri/${id}`,
  },
  {
    name: 'Boreale',
    path: `${boreale.path}/2a3b4c5d`,
    space: boreale.space,
    author: await connect(boreale.space, boreale.customer, 'penna'),
    worker: await connect(boreale.space, boreale.studio, 'lente'),
    thread: (id) => `/spazi/${boreale.path}/apri/${id}`,
  },
]
await Promise.all(
  places.map(async ({ path, space }) => {
    await registerChannel(db, { path, name: 'testi', spaceId: space.id })
  })
)

const ids = (rows) => rows.map(({ id }) => id).toSorted()
const roots = ({ threads }) => ids(threads.map(({ root }) => root))
const channelOf = async (id) => {
  const { message } = await team.thread(id)
  return message.channel
}

test('each connection reads, searches, lists and works on the #testi of its own space', async () => {
  const written = await Array.fromAsync(places, async ({ name, path, author, worker }) => {
    const { message } = await author.call('post_message', {
      channel: 'testi',
      text: `Albatros per ${name}`,
      to: worker.handle,
      idempotencyKey: 'bozza',
      attachments: [{ name: 'bozza.txt', text: `Solo per ${name}` }],
    })
    assert.equal(message.channel, 'testi')
    const { task } = await author.call('create_task', {
      channel: 'testi',
      text: `Rivedi la bozza di ${name}`,
      expectedResult: 'Tre note',
      assignTo: worker.handle,
      labels: { project: 'Lancio' },
      idempotencyKey: 'revisione',
    })
    assert.equal(task.channel, 'testi')
    assert.deepEqual([await channelOf(message.id), await channelOf(task.id)], [path, path])
    return { message, task }
  })
  await Array.fromAsync(places.entries(), async ([index, { name, worker, thread }]) => {
    const { call } = worker
    const { message, task } = written[index]
    const mine = ids([message, task])
    const { channels } = await call('list_channels')
    assert.deepEqual(channels, [
      { name: 'generale', private: false },
      { name: 'testi', private: false },
    ])
    const { messages } = await call('read_channel', { channel: 'testi' })
    assert.deepEqual(ids(messages), mine)
    assert.deepEqual(roots(await call('list_threads', { channel: 'testi' })), mine)
    const everywhere = await call('search_messages', { text: 'albatros' })
    assert.deepEqual(roots(everywhere), [message.id])
    const here = await call('search_messages', { text: 'albatros', channel: 'testi' })
    assert.deepEqual(roots(here), [message.id])
    assert.deepEqual(
      here.searched.map(({ channel }) => channel),
      ['testi']
    )
    const { tasks } = await call('list_tasks', { channel: 'testi', compact: true })
    assert.deepEqual(
      tasks.map(({ id, channel, url }) => ({ id, channel, path: new URL(url).pathname })),
      [{ id: task.id, channel: 'testi', path: thread(task.id) }]
    )
    const { tasks: anywhere } = await call('list_tasks')
    assert.deepEqual(ids(anywhere), [task.id])
    const { projects } = await call('list_projects')
    assert.deepEqual(projects[0].channels, ['testi'])
    const { items } = await call('read_inbox', { channel: 'testi' })
    assert.deepEqual(items.map(({ thread: id }) => id).toSorted(), mine)
    assert.equal(items[0].first.channel, 'testi')
    const briefing = await call('get_briefing')
    assert.deepEqual(ids(briefing.assigned), [task.id])
    assert.deepEqual(
      briefing.inbox.items.map(({ channel }) => channel),
      ['testi', 'testi']
    )
    const [{ id: attachment }] = message.attachments
    const { text } = await call('read_attachment', { message: message.id, attachment })
    assert.equal(text, `Solo per ${name}`)
    const { url } = await call('read_thread', { id: message.id })
    assert.equal(new URL(url).pathname, thread(message.id))
    await Promise.all(
      written
        .filter((_, other) => other !== index)
        .map(async ({ message: { id, attachments } }) => {
          const { error: unread } = await call('read_thread', { id })
          assert.equal(unread.code, 'not_found')
          const { error: closed } = await call('read_attachment', { message: id, attachment: attachments[0].id })
          assert.equal(closed.code, 'not_found')
        })
    )
    const { task: claimed, claim } = await call('claim_task', { channel: 'testi' })
    assert.equal(claimed.id, task.id)
    const { task: done } = await call('complete_task', { id: task.id, epoch: claim.epoch, result: 'Tre note' })
    assert.equal(done.task.state, 'completed')
  })
})

test('a client space asks its decisions on the tasks of any of its channels', async () => {
  const [, { path, author, worker }] = places
  const { task } = await author.call('create_task', {
    channel: 'testi',
    text: 'Scegli il titolo',
    expectedResult: 'Un titolo',
    assignTo: worker.handle,
    idempotencyKey: 'titolo',
  })
  const { claim } = await worker.call('claim_task', { id: task.id })
  const proposal = {
    id: task.id,
    epoch: claim.epoch,
    side: 'client',
    question: 'Va bene “Albatros”?',
    consequence: 'Sarà il titolo della bozza.',
  }
  const { decision, task: held } = await worker.call('request_decision', proposal)
  assert.equal(decision.status, 'waiting')
  assert.equal(decision.decider, 'giulia')
  assert.equal(held.task.state, 'blocked')
  assert.equal(await channelOf(task.id), path)
})

const everyTool = async (author, worker, { member, assignee }) => {
  const { handle, used } = author
  const channel = 'testi'
  const call = async (tool, args) => {
    const answer = await author.call(tool, args)
    assert.equal(answer.error, undefined, `${tool}: ${JSON.stringify(answer.error)}`)
    return answer
  }
  await call('whoami')
  await call('list_people', { channel })
  await call('create_channel', { name: 'note', private: true })
  await call('add_channel_member', { channel: 'note', handle: member })
  await call('list_channels')
  const start = await call('read_inbox', { channel })
  const { message } = await call('post_message', { channel, text: `Leggi @${worker.handle}`, attachments: [{ name: 'a.txt', text: 'a' }] })
  const { id } = message
  const { newestReply: after } = await call('read_thread', { id })
  await worker.call('reply', { id, text: `Letto @${handle}` })
  const { event } = await call('wait_for_activity', { channel, after, timeoutSeconds: 1 })
  assert.equal(event.channel, channel)
  const { item } = await call('wait_for_inbox', { channel, after: start.cursor, timeoutSeconds: 1 })
  assert.equal(item.last.channel, channel)
  await call('list_mentions')
  await call('read_channel', { channel })
  await call('list_threads', { channel })
  await call('search_messages', { text: 'leggi' })
  await call('show_status', { id })
  await call('reply', { id, text: 'Grazie' })
  await call('edit_message', { id, text: 'Leggi pure' })
  await call('react', { id, emoji: 'thumbs_up' })
  await call('label_message', { id, set: { fase: 'bozza' } })
  await call('read_attachment', { message: id, attachment: message.attachments[0].id })
  await call('update_inbox', { action: 'follow', channel })
  const { schedule } = await call('schedule_message', { channel, text: 'Domani', in: '1d' })
  assert.equal(schedule.channel, channel)
  const { schedules } = await call('list_schedules', { channel })
  assert.equal(schedules[0].channel, channel)
  await call('cancel_schedule', { id: schedule.id, channel })
  const plan = [{ text: 'Uno', assignTo: 'me', labels: { project: 'Lancio' } }, { text: 'Due' }, { text: 'Tre' }]
  const { tasks } = await call('plan_tasks', { channel, tasks: plan })
  const [first, second, third] = tasks.map((task) => task.id)
  await call('set_task_needs', { id: third, needs: [second] })
  await call('assign_task', { id: second, assignTo: assignee })
  await call('claim_task', { id: first })
  await call('get_briefing', { channel })
  await call('renew_task', { id: first })
  await call('release_task', { id: first })
  await call('claim_task', { id: first })
  await call('block_task', { id: first, question: 'Quale tono?' })
  await call('unblock_task', { id: first })
  const { claim } = await call('claim_task', { id: first })
  const proposal = { side: 'team', question: 'Va bene “Lancio”?', consequence: 'Sarà il titolo.' }
  await call('request_decision', { id: first, epoch: claim.epoch, ...proposal })
  await call('request_decision', { id: first, epoch: claim.epoch, withdraw: true })
  await call('claim_task', { id: first })
  await call('fail_task', { id: first, reason: 'Manca la fonte' })
  await call('reopen_task', { id: first })
  await call('cancel_task', { id: second, reason: 'Superato' })
  await call('list_tasks', { state: 'all' })
  await call('list_projects', { channel })
  await call('delete_message', { id })
  const { task } = await call('create_task', { channel, text: 'Quattro', claim: true })
  await call('complete_task', { id: task.id, result: 'Fatto' })
  const offered = await connectedTools(author)
  assert.deepEqual(
    offered.filter((name) => !used.has(name)),
    []
  )
}

test('no tool output contains a path, in Interno and in a client space', async () => {
  const [{ author, worker }, { author: client, worker: reviewer }] = places
  await everyTool(author, worker, { member: ines.handle, assignee: worker.handle })
  await everyTool(reviewer, client, { member: aurora.customer.handle, assignee: aurora.studio.handle })
})

const connectedTools = async ({ send }) => {
  const { rpcOver } = await import('../testing/mcp.mjs')
  const { tools } = await rpcOver(send)('tools/list')
  return tools.map(({ name }) => name)
}

test('in a private channel only its members are listed, mentioned and assigned', async () => {
  const { space, customer, studio, path: slug } = aurora
  const path = `${slug}/3a4b5c6d`
  const bruno = await addClient(db, space, 'bruno')
  await openPrivate(space, path, 'trattativa', [studio, customer])
  const writer = await connect(space, customer, 'trattativa')
  const inside = await connect(space, studio, 'trattativa')
  const outside = await connect(space, bruno, 'trattativa')
  const channel = 'trattativa'
  const { people, agents } = await writer.call('list_people', { channel })
  assert.deepEqual(people.map(({ handle }) => handle).toSorted(), ['admin', 'giulia'])
  assert.equal(
    agents.some(({ handle }) => handle === outside.handle),
    false
  )
  const text = `Ne parliamo con @bruno e @${outside.handle}`
  const { message } = await writer.call('post_message', { channel, text, to: inside.handle, idempotencyKey: 'offerta' })
  assert.equal(await channelOf(message.id), path)
  const { items } = await team.as('bruno').inbox.items({ limit: 5 })
  assert.deepEqual(items, [])
  const task = { channel, text: 'Prepara la proposta', expectedResult: 'Una pagina' }
  await Array.fromAsync(['bruno', outside.handle], async (handle) => {
    const { error: recipient } = await writer.call('post_message', { channel, text: 'Ciao', to: handle, idempotencyKey: handle })
    assert.equal(recipient.code, 'invalid_recipient')
    const { error: assignee } = await writer.call('create_task', { ...task, assignTo: handle, idempotencyKey: handle })
    assert.equal(assignee.code, 'invalid_assignee')
  })
  const { task: assigned } = await writer.call('create_task', { ...task, assignTo: inside.handle, idempotencyKey: 'proposta' })
  assert.equal(await channelOf(assigned.id), path)
  const { channels } = await outside.call('list_channels')
  assert.deepEqual(
    channels.map(({ name }) => name),
    ['generale', 'testi']
  )
  const { error: hidden } = await outside.call('read_channel', { channel })
  assert.equal(hidden.code, 'not_found')
  const { threads } = await outside.call('search_messages', { text: 'parliamo' })
  assert.deepEqual(threads, [])
})

test('writing in a missing channel opens it in every space and answers channel_exists for one you cannot read', async () => {
  const [{ author, worker }, { author: client, worker: reviewer }] = places
  const { message } = await author.call('post_message', { channel: 'ricerca', text: 'Primo appunto' })
  assert.equal(await channelOf(message.id), await channelPathOf(db, INTERNAL, 'ricerca'))
  const { channels } = await worker.call('list_channels')
  assert.deepEqual(
    channels.find(({ name }) => name === 'ricerca'),
    { name: 'ricerca', private: false }
  )
  await openPrivate(interno, 'generale/4a5b6c7d', 'direzione', [luca])
  const { error: taken } = await worker.call('post_message', { channel: 'direzione', text: 'Ci siete?' })
  assert.equal(taken.code, 'channel_exists')
  const { message: note } = await client.call('post_message', { channel: 'ricerca', text: 'Primo appunto', to: reviewer.handle })
  const path = await channelPathOf(db, aurora.space.id, 'ricerca')
  assert.equal(await channelOf(note.id), path)
  assert.notEqual(path, await channelPathOf(db, INTERNAL, 'ricerca'))
  const { error: elsewhere } = await worker.call('read_thread', { id: note.id })
  assert.equal(elsewhere.code, 'not_found')
})

test('a client agent can take only its own reservation from a queue', async () => {
  const [, { path, author }] = places
  const channel = 'testi'
  const labels = { project: 'Cliente' }
  const label = 'project=Cliente'
  const free = await team.tasks.create(path, { text: 'Libero', labels })
  const skipped = await author.call('claim_task', { channel, label })
  assert.equal(skipped.reason, 'none_for_you')
  const { actor } = await team.as(author.handle).me()
  const mine = await team.tasks.create(path, { text: 'Riservato', for: actor, labels })
  const claimed = await author.call('claim_task', { channel, label })
  assert.equal(claimed.task.id, mine.task.id)
  const { message } = await team.thread(free.task.id)
  assert.equal(message.task.state, 'ready')
})
