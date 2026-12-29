import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { INTERNAL } from '../../lib/spaces/identity.ts'
import { setLevel } from '../../lib/spaces/internal-agents.ts'
import { addColleague, createPilot } from '../../lib/testing/spaces.mjs'
import { createMember, grantAccess, joinChannel, makePrivate, registerChannel, testWorkspace } from '../../lib/testing/workspace.mjs'

const { db, team } = await testWorkspace({ channels: ['riservato', 'direzione'] })
const { path: aurora, space: auroraSpace, customer: giulia } = await createPilot(db)
const luca = await addColleague(db, auroraSpace, 'luca')
await setLevel(db, auroraSpace.id, 'dev', 'team')
const testi = { interno: 'generale/0a1b2c3d', aurora: `${aurora}/1a2b3c4d` }
const trattativa = `${aurora}/2a3b4c5d`
await registerChannel(db, { path: testi.interno, name: 'testi' })
await registerChannel(db, { path: testi.aurora, name: 'testi', spaceId: auroraSpace.id })
await registerChannel(db, { path: trattativa, name: 'trattativa', spaceId: auroraSpace.id })
await makePrivate(db, trattativa, luca.userId)
await joinChannel(db, trattativa, luca.userId)
const mara = await createMember(db, 'mara')
await createMember(db, 'elisa')
await makePrivate(db, 'riservato', mara)
await makePrivate(db, 'direzione', 'user-admin')
await joinChannel(db, 'riservato', mara)
await joinChannel(db, 'direzione', 'user-admin')
await joinChannel(db, 'direzione', mara)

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

const work = await team.as('admin').post('generale', '@dev sistema il listino')
const { principal } = await team.me()
const giver = { userId: 'user-admin', handle: 'admin' }
const turn = { giver, thread: work.id, channel: 'generale', dispatch: { id: 'd1', attempt: 'a1' }, claimEpoch: null }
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
      { space: INTERNAL, spaceName: 'Interno', channel: 'direzione', isPrivate: true, readers: 'Privato · admin, mara' },
      { space: INTERNAL, spaceName: 'Interno', channel: 'generale', isPrivate: false, readers: 'Lo legge tutto il Team' },
      { space: INTERNAL, spaceName: 'Interno', channel: 'testi', isPrivate: false, readers: 'Lo legge tutto il Team' },
      { space: aurora, spaceName: 'Aurora', channel: 'generale', isPrivate: false, readers: 'Lo leggono Team e Aurora' },
      { space: aurora, spaceName: 'Aurora', channel: 'testi', isPrivate: false, readers: 'Lo leggono Team e Aurora' },
    ]
  )
  const request = await team.as('giulia').post(testi.aurora, 'Quando arriva la bozza?')
  const forLuca = askedBy(luca, request)
  assert.deepEqual(placesOf(await run('channels', {}, forLuca)), [
    'aurora #generale',
    'aurora #testi',
    'aurora #trattativa',
    'interno #direzione',
    'interno #generale',
    'interno #testi',
  ])

  const secret = await team.as('mara').post('riservato', 'Solo per noi')
  await assert.rejects(run('read', { thread: secret.id }), { message: 'Questo thread non esiste o non puoi leggerlo.' })
  await assert.rejects(run('read', { channel: 'riservato' }), { message: '#riservato non esiste in questo spazio o non puoi leggerlo.' })
  await assert.rejects(run('reply', { thread: secret.id, text: 'Ciao' }), /non puoi leggerlo/u)
  await assert.rejects(run('react', { id: secret.id, emoji: 'eyes' }), /non puoi leggerlo/u)

  const there = { space: aurora, channel: 'testi' }
  await run('reply', { thread: request.id, text: 'Domani' })
  await run('react', { id: request.id, emoji: 'eyes' })
  const { id: opened } = await run('post', { ...there, text: 'Ecco la bozza' })
  const { id: created } = await run('create_task', { ...there, text: 'Rileggere la bozza' }, forLuca)
  const { id: scheduled } = await run('schedule', { ...there, text: 'Ci sono novità?', in: '1h' }, forLuca)
  const { space, channel, messages } = await run('read', { thread: request.id })
  assert.deepEqual({ space, channel }, there)
  assert.deepEqual(
    messages.map(({ author, text }) => `${author}: ${text}`),
    ['giulia: Quando arriva la bozza?', 'dev: Domani']
  )
  const [{ channel: postedIn }, { channel: createdIn, reactions: none }, { reactions }] = await Promise.all(
    [opened, created, request.id].map(rootOf)
  )
  assert.deepEqual([postedIn, createdIn], [testi.aurora, testi.aurora])
  assert.equal(none.eyes, undefined)
  assert.equal(reactions.eyes.length, 1)
  assert.deepEqual(await run('cancel_schedule', { id: scheduled }), { ok: true })
})

test('in a private channel without the administrator Dev answers the person who asked', async () => {
  const question = await team.as('luca').post(trattativa, '@dev quanto manca?')
  await assert.rejects(run('read', { thread: question.id }), /non puoi leggerlo/u)
  const forLuca = askedBy(luca, question)
  await run('reply', { text: '@luca un giorno' }, forLuca)
  const { channel, messages } = await run('read', {}, forLuca)
  assert.equal(channel, 'trattativa')
  assert.deepEqual(
    messages.map(({ role, text }) => ({ role, text })),
    [
      { role: 'gives_work', text: '@dev quanto manca?' },
      { role: 'you', text: '@luca un giorno' },
    ]
  )
  const { items } = await team.as('luca').inbox.items({ unread: true })
  assert.ok(items.some(({ thread, reasons }) => thread === question.id && reasons.includes('mention')))
})

test('the messages that give work are those of whoever may give it in the space of the thread', async () => {
  const people = ['admin', 'luca', 'giulia', 'dev']
  const rolesIn = async (channel) => {
    const root = await team.as('mara').post(channel, 'Novità?')
    await Array.fromAsync(people, async (handle) => await team.as(handle).reply(root.id, 'Nessuna'))
    const { messages } = await run('read', { thread: root.id })
    return Object.fromEntries(messages.map(({ author, role }) => [author, role]))
  }
  assert.deepEqual(await rolesIn(testi.aurora), { mara: 'other', admin: 'gives_work', luca: 'gives_work', giulia: 'other', dev: 'you' })
  assert.deepEqual(await rolesIn(testi.interno), { mara: 'other', admin: 'gives_work', luca: 'other', giulia: 'other', dev: 'you' })
})

const inTesti = async (space) => {
  const place = { ...(space !== undefined && { space }), channel: 'testi' }
  const { threads, ...read } = await run('read', place)
  const { tasks } = await run('tasks', place)
  const { schedules } = await run('schedules', place)
  const texts = [...threads, ...tasks, ...schedules].map(({ text }) => text)
  const places = [read, ...tasks, ...schedules].map(({ space: where, channel }) => `${where} #${channel}`)
  return { texts, places: [...new Set(places)] }
}

test('the same channel name in two spaces needs the space', async () => {
  const { id } = await run('post', { channel: 'testi', text: 'Bozza interna' })
  const opened = await rootOf(id)
  assert.equal(opened.channel, testi.interno)
  await run('create_task', { channel: 'testi', text: 'Compito interno' })
  await run('schedule', { channel: 'testi', text: 'Promemoria interno', in: '1d' })
  const client = team.as('giulia')
  await client.post(testi.aurora, 'Bozza di Aurora')
  await client.tasks.create(testi.aurora, 'Compito di Aurora')
  await client.schedule(testi.aurora, { text: 'Promemoria di Aurora', in: '1d' })

  const { texts, places } = await inTesti()
  assert.deepEqual(places, [`${INTERNAL} #testi`])
  assert.deepEqual(new Set(texts), new Set(['Bozza interna', 'Compito interno', 'Promemoria interno', 'Novità?']))
  assert.deepEqual(await inTesti(INTERNAL), { texts, places })
  const shared = await inTesti(aurora)
  assert.deepEqual(shared.places, [`${aurora} #testi`])
  assert.ok(new Set(shared.texts).isSupersetOf(new Set(['Bozza di Aurora', 'Compito di Aurora', 'Promemoria di Aurora'])))
  assert.ok(new Set(shared.texts).isDisjointFrom(new Set(['Bozza interna', 'Compito interno', 'Promemoria interno'])))
  await assert.rejects(run('read', { space: aurora, channel: 'direzione' }), /#direzione non esiste in questo spazio/u)
})

test('without a thread Dev reads and answers the one it works on', async () => {
  const { id } = await run('reply', { text: 'Ci lavoro' })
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
  const root = await author.post('generale', 'Requisiti')
  await author.reply(root.id, 'Primo')
  const last = await author.reply(root.id, 'Secondo')
  assert.deepEqual(await firstTexts(root.id), ['Requisiti', 'Primo'])
  assert.deepEqual(await firstTexts(last.id), ['Requisiti', 'Primo'])
})

test('Dev opens threads and mentions only those who can read the channel', async () => {
  const { actors } = await run('actors', { channel: 'direzione' })
  assert.deepEqual(
    actors.map(({ handle }) => handle),
    ['admin', 'mara', codex]
  )
  const { id } = await run('post', { channel: 'direzione', text: `@mara e @${codex}, avvisate @elisa` })
  const { text, by } = await rootOf(id)
  assert.equal(by.profile ?? by.actor.split(':').at(-1), 'dev')
  assert.match(text, /^@\[[^\]]*mara\] e @\[[^\]]*codex--mara\], avvisate @elisa$/u)
  const { threads } = await run('read', { channel: 'direzione' })
  assert.equal(threads[0].text, `@mara e @${codex}, avvisate @elisa`)
})

test('Dev mentions and assigns only people of the space of the channel, clients included', async () => {
  const there = { space: aurora, channel: 'testi' }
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
  assert.deepEqual(await run('actors', {}, askedBy(luca, { id: work.id, channel: testi.aurora })), { actors })
  const { id: opened } = await run('post', { ...there, text: '@giulia, chiedi a @mara' })
  const { text } = await rootOf(opened)
  assert.match(text, /^@\[[^\]]*giulia\], chiedi a @mara$/u)

  const { id } = await run('create_task', { ...there, text: 'Approvare i prezzi', assignee: 'giulia' })
  const { tasks } = await run('tasks', there)
  const { assignee } = tasks.find((task) => task.id === id)
  assert.equal(assignee, 'giulia')
  await assert.rejects(run('create_task', { ...there, text: 'Approvare i prezzi', assignee: 'mara' }), /non può ricevere task in #testi/u)
  await assert.rejects(run('create_task', { channel: 'testi', text: 'Approvare i prezzi', assignee: 'giulia' }), /non può ricevere/u)
})

test('Dev gives tasks to people and agents but not to itself', async () => {
  const fields = { project: 'Listino', priority: 'high', due: '2027-01-15' }
  const { id } = await run('create_task', { channel: 'generale', text: 'Rileggere i prezzi', assignee: '@mara', fields })
  const { id: next } = await run('create_task', { channel: 'generale', text: 'Pubblicare i prezzi', assignee: codex, needs: [id] })
  const { tasks } = await run('tasks', { channel: 'generale' })
  const seen = Object.fromEntries(tasks.map(({ id: task, assignee, task: { state } }) => [task, { assignee, state }]))
  assert.deepEqual(seen, { [id]: { assignee: 'mara', state: 'ready' }, [next]: { assignee: codex, state: 'waiting' } })
  const { labels } = await rootOf(id)
  assert.equal(labels.project, 'Listino')
  assert.equal(labels.due, '2027-01-15')
  await assert.rejects(run('create_task', { channel: 'generale', text: 'Il resto', assignee: 'dev' }), /non può ricevere/u)
  await assert.rejects(run('create_task', { channel: 'direzione', text: 'Il resto', assignee: 'elisa' }), /non può ricevere/u)
})

test('Dev cancels only its own scheduled messages', async () => {
  const mine = await run('schedule', { text: 'Come va il listino?', in: '1d' })
  assert.equal(mine.thread, work.id)
  const theirs = await team.as('admin').schedule('generale', { text: 'Riunione', in: '1d' })
  const { schedules } = await run('schedules', { channel: 'generale' })
  assert.deepEqual(new Set(schedules.map(({ id }) => id)), new Set([mine.id, theirs.id]))
  await assert.rejects(run('cancel_schedule', { id: theirs.id }), /programmato tu/u)
  assert.deepEqual(await run('cancel_schedule', { id: mine.id }), { ok: true })
})

test('Dev does nothing without a person who may give it work', async () => {
  const other = { ...giverAuth(principal, turn), authenticator: 'local-dev' }
  await assert.rejects(run('channels', {}, other), /non è stato avviato da chi può dare lavoro a Dev/u)
  await assert.rejects(run('channels', {}, null), /non è stato avviato da chi può dare lavoro a Dev/u)

  const { recordMessage } = await import('../../lib/dev-agent/records.ts')
  await setLevel(db, auroraSpace.id, 'dev', 'disabled')
  const input = { threadId: 'altrove', messageId: 'altrove', channel: aurora, userId: giver.userId }
  const { status } = await prepareDispatch(db, {}, await recordMessage(db, input))
  assert.equal(status, 'refused')
})

test('Dev cannot cancel a reminder in a channel unavailable to the current principal', async () => {
  const testRoot = await team.as('luca').post(trattativa, 'Promemoria')
  const reminder = await run('schedule', { channel: 'trattativa', text: 'audit', in: '1h' }, askedBy(luca, testRoot))
  const visible = await run('schedules')
  assert.equal(
    visible.schedules.some((s) => s.id === reminder.id),
    false
  )
  await assert.rejects(run('cancel_schedule', { id: reminder.id }), /programmato tu/u)
  assert.deepEqual(await run('cancel_schedule', { id: reminder.id }, askedBy(luca, testRoot)), { ok: true })
})

test('Dev cannot add a dependency from another readable channel', async () => {
  const { id } = await run('create_task', { channel: 'generale', text: 'Preparare' })
  await assert.rejects(
    run('create_task', { channel: 'testi', text: 'Pubblicare', needs: [id] }),
    (error) => error.status === 400 || error.status === 404
  )
})

test('Dev can reach a channel beyond a single Board permission header', async () => {
  const names = Array.from({ length: 130 }, (_, i) => `redazione-${i}`)
  await Promise.all(
    names.map(async (name) => {
      await registerChannel(db, { path: name, name })
    })
  )
  const channel = names.at(-1)
  const { id } = await run('post', { channel, text: 'Bozza' })
  const read = await run('read', { thread: id })
  assert.equal(read.channel, channel)
  await run('react', { id, emoji: 'eyes' })
  const task = await run('create_task', { channel, text: 'Controlla' })
  const page = await run('tasks', { channel })
  assert.ok(page.tasks.some((row) => row.id === task.id))
  await assert.rejects(run('tasks'), /Indica un canale/u)
  const reminder = await run('schedule', { channel, text: 'Rileggi', in: '1h' })
  const visible = await run('schedules')
  assert.ok(visible.schedules.some((schedule) => schedule.id === reminder.id))
  assert.deepEqual(await run('cancel_schedule', { id: reminder.id }), { ok: true })
})
