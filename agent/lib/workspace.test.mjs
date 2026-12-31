import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { INTERNAL } from '../../lib/spaces/identity.ts'
import { setLevel } from '../../lib/spaces/internal-agents.ts'
import { addColleague, createPilot } from '../../lib/testing/spaces.mjs'
import { createMember, grantAccess, joinChannel, makePrivate, registerChannel, testWorkspace } from '../../lib/testing/workspace.mjs'

const { db, team } = await testWorkspace({ channels: ['confidential', 'management'] })
const { path: aurora, space: auroraSpace, customer: giulia } = await createPilot(db)
const luca = await addColleague(db, auroraSpace, 'luca')
await setLevel(db, auroraSpace.id, 'dev', 'team')
const copy = { internal: 'general/0a1b2c3d', aurora: `${aurora}/1a2b3c4d` }
const negotiation = `${aurora}/2a3b4c5d`
await registerChannel(db, { path: copy.internal, name: 'copy' })
await registerChannel(db, { path: copy.aurora, name: 'copy', spaceId: auroraSpace.id })
await registerChannel(db, { path: negotiation, name: 'negotiation', spaceId: auroraSpace.id })
await makePrivate(db, negotiation, luca.userId)
await joinChannel(db, negotiation, luca.userId)
const mara = await createMember(db, 'mara')
await createMember(db, 'elisa')
await makePrivate(db, 'confidential', mara)
await makePrivate(db, 'management', 'user-admin')
await joinChannel(db, 'confidential', mara)
await joinChannel(db, 'management', 'user-admin')
await joinChannel(db, 'management', mara)

const { upsertAgentIdentity } = await import('../../lib/mcp/identity.ts')
const connectAgent = async ({ userId, handle }, organizationId) => {
  const clientId = `codex-${handle}`
  await grantAccess(db, userId, clientId, organizationId)
  const { profile } = await upsertAgentIdentity({ organizationId, userId, userHandle: handle, agentName: 'Codex', clientId })
  return profile
}
const codex = await connectAgent({ userId: mara, handle: 'mara' }, INTERNAL)
const codexOfGiulia = await connectAgent(giulia, auroraSpace.id)

const { prepareDispatch } = await import('./work.ts')
const { database } = await import('./db.ts')
const { giverAuth } = await import('./session.ts')
after(async () => {
  const agentDatabase = await database()
  await agentDatabase.$client.end()
})

const work = await team.as('admin').post('general', '@dev set up the price list')
const { principal } = await team.me()
const giver = { userId: 'user-admin', handle: 'admin' }
const turn = { giver, thread: work.id, channel: 'general', dispatch: { id: 'd1', attempt: 'a1' }, claimEpoch: null }
let calls = 0
const run = async (tool, input = {}, current = giverAuth(principal, turn)) => {
  const { default: definition } = await import(`../tools/board__${tool}.ts`)
  calls += 1
  return await definition.execute(definition.inputSchema.parse(input), {
    callId: `call-${calls}`,
    session: { id: 'session', auth: { current } },
  })
}
const askedBy = (person, thread) => giverAuth(principal, { ...turn, giver: person, thread: thread.id, channel: thread.channel })
const rootOf = async (id) => {
  const { message } = await team.thread(id)
  return message
}

const placesOf = ({ channels }) => channels.map(({ space, channel }) => `${space === aurora ? 'aurora' : space} #${channel}`).toSorted()

test('Dev reads and writes where the administrator or the person who asked can read, in every space', async () => {
  const { channels } = await run('channels')
  assert.deepEqual(
    channels.toSorted((a, b) => `${a.space}/${a.channel}`.localeCompare(`${b.space}/${b.channel}`)),
    [
      { space: INTERNAL, spaceName: 'Internal', channel: 'copy', isPrivate: false, readers: 'Read by the whole Team' },
      { space: INTERNAL, spaceName: 'Internal', channel: 'general', isPrivate: false, readers: 'Read by the whole Team' },
      { space: INTERNAL, spaceName: 'Internal', channel: 'management', isPrivate: true, readers: 'Private · admin, mara' },
      { space: aurora, spaceName: 'Aurora', channel: 'copy', isPrivate: false, readers: 'Read by Team and Aurora' },
      { space: aurora, spaceName: 'Aurora', channel: 'general', isPrivate: false, readers: 'Read by Team and Aurora' },
    ]
  )
  const request = await team.as('giulia').post(copy.aurora, 'When does the draft arrive?')
  const forLuca = askedBy(luca, request)
  assert.deepEqual(placesOf(await run('channels', {}, forLuca)), [
    'aurora #copy',
    'aurora #general',
    'aurora #negotiation',
    'internal #copy',
    'internal #general',
    'internal #management',
  ])

  const secret = await team.as('mara').post('confidential', 'Just for us')
  await assert.rejects(run('read', { thread: secret.id }), { message: 'This thread does not exist or you cannot read it.' })
  await assert.rejects(run('read', { channel: 'confidential' }), {
    message: '#confidential does not exist in this space or you cannot read it.',
  })
  await assert.rejects(run('reply', { thread: secret.id, text: 'Hi' }), /cannot read it/u)
  await assert.rejects(run('react', { id: secret.id, emoji: 'eyes' }), /cannot read it/u)

  const there = { space: aurora, channel: 'copy' }
  await run('reply', { thread: request.id, text: 'Tomorrow' })
  await run('react', { id: request.id, emoji: 'eyes' })
  const { id: opened } = await run('post', { ...there, text: 'Here is the draft' })
  const { id: created } = await run('create_task', { ...there, text: 'Reread the draft' }, forLuca)
  const { id: scheduled } = await run('schedule', { ...there, text: 'Any news?', in: '1h' }, forLuca)
  const { space, channel, messages } = await run('read', { thread: request.id })
  assert.deepEqual({ space, channel }, there)
  assert.deepEqual(
    messages.map(({ author, text }) => `${author}: ${text}`),
    ['giulia: When does the draft arrive?', 'dev: Tomorrow']
  )
  const [{ channel: postedIn }, { channel: createdIn, reactions: none }, { reactions }] = await Promise.all(
    [opened, created, request.id].map(rootOf)
  )
  assert.deepEqual([postedIn, createdIn], [copy.aurora, copy.aurora])
  assert.equal(none.eyes, undefined)
  assert.equal(reactions.eyes.length, 1)
  assert.deepEqual(await run('cancel_schedule', { id: scheduled }), { ok: true })
})

test('in a private channel without the administrator Dev answers the person who asked', async () => {
  const question = await team.as('luca').post(negotiation, '@dev how much is left?')
  await assert.rejects(run('read', { thread: question.id }), /cannot read it/u)
  const forLuca = askedBy(luca, question)
  await run('reply', { text: '@luca one day' }, forLuca)
  const { channel, messages } = await run('read', {}, forLuca)
  assert.equal(channel, 'negotiation')
  assert.deepEqual(
    messages.map(({ role, text }) => ({ role, text })),
    [
      { role: 'gives_work', text: '@dev how much is left?' },
      { role: 'you', text: '@luca one day' },
    ]
  )
  const { items } = await team.as('luca').inbox.items({ unread: true })
  assert.ok(items.some(({ thread, reasons }) => thread === question.id && reasons.includes('mention')))
})

test('the messages that give work are those of whoever may give it in the space of the thread', async () => {
  const people = ['admin', 'luca', 'giulia', 'dev']
  const rolesIn = async (channel) => {
    const root = await team.as('mara').post(channel, 'News?')
    await Array.fromAsync(people, async (handle) => await team.as(handle).reply(root.id, 'None'))
    const { messages } = await run('read', { thread: root.id })
    return Object.fromEntries(messages.map(({ author, role }) => [author, role]))
  }
  assert.deepEqual(await rolesIn(copy.aurora), { mara: 'other', admin: 'gives_work', luca: 'gives_work', giulia: 'other', dev: 'you' })
  assert.deepEqual(await rolesIn(copy.internal), { mara: 'other', admin: 'gives_work', luca: 'other', giulia: 'other', dev: 'you' })
})

const inCopy = async (space) => {
  const place = { ...(space !== undefined && { space }), channel: 'copy' }
  const { threads, ...read } = await run('read', place)
  const { tasks } = await run('tasks', place)
  const { schedules } = await run('schedules', place)
  const texts = [...threads, ...tasks, ...schedules].map(({ text }) => text)
  const places = [read, ...tasks, ...schedules].map(({ space: where, channel }) => `${where} #${channel}`)
  return { texts, places: [...new Set(places)] }
}

test('the same channel name in two spaces needs the space', async () => {
  const { id } = await run('post', { channel: 'copy', text: 'Internal draft' })
  const opened = await rootOf(id)
  assert.equal(opened.channel, copy.internal)
  await run('create_task', { channel: 'copy', text: 'Internal task' })
  await run('schedule', { channel: 'copy', text: 'Internal reminder', in: '1d' })
  const client = team.as('giulia')
  await client.post(copy.aurora, 'Aurora draft')
  await client.tasks.create(copy.aurora, 'Aurora task')
  await client.schedule(copy.aurora, { text: 'Aurora reminder', in: '1d' })

  const { texts, places } = await inCopy()
  assert.deepEqual(places, [`${INTERNAL} #copy`])
  assert.deepEqual(new Set(texts), new Set(['Internal draft', 'Internal task', 'Internal reminder', 'News?']))
  assert.deepEqual(await inCopy(INTERNAL), { texts, places })
  const shared = await inCopy(aurora)
  assert.deepEqual(shared.places, [`${aurora} #copy`])
  assert.ok(new Set(shared.texts).isSupersetOf(new Set(['Aurora draft', 'Aurora task', 'Aurora reminder'])))
  assert.ok(new Set(shared.texts).isDisjointFrom(new Set(['Internal draft', 'Internal task', 'Internal reminder'])))
  await assert.rejects(run('read', { space: aurora, channel: 'management' }), /#management does not exist in this space/u)
})

test('without a thread Dev reads and answers the one it works on', async () => {
  const { id } = await run('reply', { text: 'I am on it' })
  const { thread, messages } = await run('read')
  assert.equal(thread, work.id)
  assert.deepEqual(
    messages.map(({ role }) => role),
    ['gives_work', 'you']
  )
  await run('react', { id: work.id, emoji: 'eyes' })
  const { reactions } = await rootOf(work.id)
  assert.equal(reactions.eyes.length, 1)
  const { messages: later } = await run('read', { after: id })
  assert.deepEqual(later, [])
})

const firstTexts = async (thread) => {
  const { messages } = await run('read', { thread, limit: 1 })
  return messages.map(({ text }) => text)
}

test('Dev reads a long thread from its first message, from any message in it', async () => {
  const author = team.as('mara')
  const root = await author.post('general', 'Requirements')
  await author.reply(root.id, 'First')
  const last = await author.reply(root.id, 'Second')
  assert.deepEqual(await firstTexts(root.id), ['Requirements', 'First'])
  assert.deepEqual(await firstTexts(last.id), ['Requirements', 'First'])
})

test('Dev opens threads and mentions only those who can read the channel', async () => {
  const { actors } = await run('actors', { channel: 'management' })
  assert.deepEqual(
    actors.map(({ handle }) => handle),
    ['admin', 'mara', codex]
  )
  const { id } = await run('post', { channel: 'management', text: `@mara and @${codex}, tell @elisa` })
  const { text, by } = await rootOf(id)
  assert.equal(by.profile ?? by.actor.split(':').at(-1), 'dev')
  assert.match(text, /^@\[[^\]]*mara\] and @\[[^\]]*codex--mara\], tell @elisa$/u)
  const { threads } = await run('read', { channel: 'management' })
  assert.equal(threads[0].text, `@mara and @${codex}, tell @elisa`)
})

test('Dev mentions and assigns only people of the space of the channel, clients included', async () => {
  const there = { space: aurora, channel: 'copy' }
  const { actors } = await run('actors', there)
  assert.deepEqual(
    actors.map(({ handle, side }) => ({ handle, side })),
    [
      { handle: 'admin', side: 'team' },
      { handle: 'giulia', side: 'client' },
      { handle: 'luca', side: 'team' },
      { handle: codexOfGiulia, side: 'client' },
    ]
  )
  assert.deepEqual(await run('actors', {}, askedBy(luca, { id: work.id, channel: copy.aurora })), { actors })
  const { id: opened } = await run('post', { ...there, text: '@giulia, ask @mara' })
  const { text } = await rootOf(opened)
  assert.match(text, /^@\[[^\]]*giulia\], ask @mara$/u)

  const { id } = await run('create_task', { ...there, text: 'Approve the prices', assignee: 'giulia' })
  const { tasks } = await run('tasks', there)
  const { assignee } = tasks.find((task) => task.id === id)
  assert.equal(assignee, 'giulia')
  await assert.rejects(run('create_task', { ...there, text: 'Approve the prices', assignee: 'mara' }), /cannot receive tasks in #copy/u)
  await assert.rejects(run('create_task', { channel: 'copy', text: 'Approve the prices', assignee: 'giulia' }), /cannot receive/u)
})

test('Dev gives tasks to people and agents but not to itself', async () => {
  const fields = { project: 'Price list', priority: 'high', due: '2027-01-15' }
  const { id } = await run('create_task', { channel: 'general', text: 'Reread the prices', assignee: '@mara', fields })
  const { id: next } = await run('create_task', { channel: 'general', text: 'Publish the prices', assignee: codex, needs: [id] })
  const { tasks } = await run('tasks', { channel: 'general' })
  const seen = Object.fromEntries(tasks.map(({ id: task, assignee, task: { state } }) => [task, { assignee, state }]))
  assert.deepEqual(seen, { [id]: { assignee: 'mara', state: 'ready' }, [next]: { assignee: codex, state: 'waiting' } })
  const { labels } = await rootOf(id)
  assert.equal(labels.project, 'Price list')
  assert.equal(labels.due, '2027-01-15')
  await assert.rejects(run('create_task', { channel: 'general', text: 'The rest', assignee: 'dev' }), /cannot receive/u)
  await assert.rejects(run('create_task', { channel: 'management', text: 'The rest', assignee: 'elisa' }), /cannot receive/u)
})

test('Dev cancels only its own scheduled messages', async () => {
  const mine = await run('schedule', { text: 'How is the price list going?', in: '1d' })
  assert.equal(mine.thread, work.id)
  const theirs = await team.as('admin').schedule('general', { text: 'Meeting', in: '1d' })
  const { schedules } = await run('schedules', { channel: 'general' })
  assert.deepEqual(new Set(schedules.map(({ id }) => id)), new Set([mine.id, theirs.id]))
  await assert.rejects(run('cancel_schedule', { id: theirs.id }), /that you scheduled/u)
  assert.deepEqual(await run('cancel_schedule', { id: mine.id }), { ok: true })
})

test('Dev does nothing without a person who may give it work', async () => {
  const other = { ...giverAuth(principal, turn), authenticator: 'local-dev' }
  await assert.rejects(run('channels', {}, other), /was not started by someone who can give work to Dev/u)
  await assert.rejects(run('channels', {}, null), /was not started by someone who can give work to Dev/u)

  const { recordMessage } = await import('../../lib/dev-agent/records.ts')
  await setLevel(db, auroraSpace.id, 'dev', 'disabled')
  const input = { threadId: 'elsewhere', messageId: 'elsewhere', channel: aurora, userId: giver.userId }
  const { status } = await prepareDispatch(db, {}, await recordMessage(db, input))
  assert.equal(status, 'refused')
})

test('Dev cannot cancel a reminder in a channel unavailable to the current principal', async () => {
  const testRoot = await team.as('luca').post(negotiation, 'Reminder')
  const reminder = await run('schedule', { channel: 'negotiation', text: 'audit', in: '1h' }, askedBy(luca, testRoot))
  const visible = await run('schedules')
  assert.equal(
    visible.schedules.some((s) => s.id === reminder.id),
    false
  )
  await assert.rejects(run('cancel_schedule', { id: reminder.id }), /that you scheduled/u)
  assert.deepEqual(await run('cancel_schedule', { id: reminder.id }, askedBy(luca, testRoot)), { ok: true })
})

test('Dev cannot add a dependency from another readable channel', async () => {
  const { id } = await run('create_task', { channel: 'general', text: 'Prepare' })
  await assert.rejects(
    run('create_task', { channel: 'copy', text: 'Publish', needs: [id] }),
    (error) => error.status === 400 || error.status === 404
  )
})

test('Dev can reach a channel beyond a single Board permission header', async () => {
  const names = Array.from({ length: 130 }, (_, i) => `editorial-${i}`)
  await Promise.all(
    names.map(async (name) => {
      await registerChannel(db, { path: name, name })
    })
  )
  const channel = names.at(-1)
  const { id } = await run('post', { channel, text: 'Draft' })
  const read = await run('read', { thread: id })
  assert.equal(read.channel, channel)
  await run('react', { id, emoji: 'eyes' })
  const task = await run('create_task', { channel, text: 'Check' })
  const page = await run('tasks', { channel })
  assert.ok(page.tasks.some((row) => row.id === task.id))
  await assert.rejects(run('tasks'), /Name one with `channel`/u)
  const reminder = await run('schedule', { channel, text: 'Reread', in: '1h' })
  const visible = await run('schedules')
  assert.ok(visible.schedules.some((schedule) => schedule.id === reminder.id))
  assert.deepEqual(await run('cancel_schedule', { id: reminder.id }), { ok: true })
})
