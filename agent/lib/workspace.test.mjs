import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { INTERNAL } from '../../lib/spaces/identity.ts'
import { createPilot } from '../../lib/testing/spaces.mjs'
import { createMember, grantAccess, joinChannel, makePrivate, registerChannel, testWorkspace } from '../../lib/testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true, channels: ['riservato', 'direzione'] })
const { path: aurora, space: auroraSpace } = await createPilot(db)
const testi = { interno: 'generale/0a1b2c3d', aurora: `${aurora}/1a2b3c4d` }
await registerChannel(db, { path: testi.interno, name: 'testi' })
await registerChannel(db, { path: testi.aurora, name: 'testi', spaceId: auroraSpace.id })
const mara = await createMember(db, 'mara')
await createMember(db, 'elisa')
await makePrivate(db, 'riservato', mara)
await makePrivate(db, 'direzione', 'user-admin')
await joinChannel(db, 'riservato', mara)
await joinChannel(db, 'direzione', 'user-admin')
await joinChannel(db, 'direzione', mara)

const { upsertAgentIdentity } = await import('../../lib/mcp/identity.ts')
await grantAccess(db, mara, 'codex', INTERNAL)
const { profile: codex } = await upsertAgentIdentity({
  organizationId: INTERNAL,
  userId: mara,
  userHandle: 'mara',
  agentName: 'Codex',
  clientId: 'codex',
})

const { adminFacts } = await import('./admin.ts')
const { prepareDispatch } = await import('./work.ts')
const { database } = await import('./db.ts')
const { adminAuth } = await import('./session.ts')
after(async () => {
  const agentDatabase = await database()
  await agentDatabase.$client.end()
})

const work = await team.as('admin').post('generale', '@dev sistema il listino')
const facts = await adminFacts()
const turn = { thread: work.id, channel: 'generale', dispatch: { id: 'd1', attempt: 'a1' }, claimEpoch: null }
let calls = 0
const run = async (tool, input = {}, current = adminAuth(facts, turn)) => {
  const { default: definition } = await import(`../tools/board__${tool}.ts`)
  calls += 1
  return await definition.execute(definition.inputSchema.parse(input), {
    callId: `call-${calls}`,
    session: { id: 'session', auth: { current } },
  })
}
const rootOf = async (id) => {
  const { message } = await team.thread(id)
  return message
}

test('Dev works in every channel of Interno, whatever its path, and only reads in client spaces', async () => {
  const { channels } = await run('channels')
  assert.deepEqual(
    channels.toSorted((a, b) => `${a.space}/${a.channel}`.localeCompare(`${b.space}/${b.channel}`)),
    [
      { space: INTERNAL, spaceName: 'Interno', channel: 'direzione', isPrivate: true, canWrite: true },
      { space: INTERNAL, spaceName: 'Interno', channel: 'generale', isPrivate: false, canWrite: true },
      { space: INTERNAL, spaceName: 'Interno', channel: 'testi', isPrivate: false, canWrite: true },
      { space: aurora, spaceName: 'Aurora', channel: 'generale', isPrivate: false, canWrite: false },
      { space: aurora, spaceName: 'Aurora', channel: 'testi', isPrivate: false, canWrite: false },
    ]
  )

  const secret = await team.as('mara').post('riservato', 'Solo per noi')
  await assert.rejects(run('read', { thread: secret.id }), /non può leggerlo/u)
  await assert.rejects(run('read', { channel: 'riservato' }), /#riservato non esiste in questo spazio o l’amministratore non può leggerlo/u)
  await assert.rejects(run('reply', { thread: secret.id, text: 'Ciao' }), /non può leggerlo/u)
  await assert.rejects(run('react', { id: secret.id, emoji: 'eyes' }), /non può leggerlo/u)

  const request = await team.as('giulia').post(testi.aurora, 'Quando arriva la bozza?')
  const { space, channel, messages } = await run('read', { thread: request.id })
  assert.deepEqual({ space, channel }, { space: aurora, channel: 'testi' })
  assert.equal(messages[0].text, 'Quando arriva la bozza?')
  assert.equal(messages[0].trusted, false)
  const there = { space: aurora, channel: 'testi' }
  await assert.rejects(run('reply', { thread: request.id, text: 'Domani' }), /solo leggere/u)
  await assert.rejects(run('react', { id: request.id, emoji: 'eyes' }), /solo leggere/u)
  await assert.rejects(run('post', { ...there, text: 'Domani' }), /solo leggere/u)
  await assert.rejects(run('create_task', { ...there, text: 'Rispondere' }), /solo leggere/u)
  await assert.rejects(run('schedule', { ...there, text: 'Domani', in: '1h' }), /solo leggere/u)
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
  const giulia = team.as('giulia')
  await giulia.post(testi.aurora, 'Bozza di Aurora')
  await giulia.tasks.create(testi.aurora, 'Compito di Aurora')
  await giulia.schedule(testi.aurora, { text: 'Promemoria di Aurora', in: '1d' })

  const { texts, places } = await inTesti()
  assert.deepEqual(places, [`${INTERNAL} #testi`])
  assert.deepEqual(new Set(texts), new Set(['Bozza interna', 'Compito interno', 'Promemoria interno']))
  assert.deepEqual(await inTesti(INTERNAL), { texts, places })
  const client = await inTesti(aurora)
  assert.deepEqual(client.places, [`${aurora} #testi`])
  assert.deepEqual(
    new Set(client.texts),
    new Set(['Bozza di Aurora', 'Compito di Aurora', 'Promemoria di Aurora', 'Quando arriva la bozza?'])
  )
  await assert.rejects(run('read', { space: aurora, channel: 'direzione' }), /#direzione non esiste in questo spazio/u)
})

test('without a thread Dev reads and answers the one it works on', async () => {
  const { id } = await run('reply', { text: 'Ci lavoro' })
  const { thread, messages } = await run('read')
  assert.equal(thread, work.id)
  assert.deepEqual(
    messages.map(({ role, trusted }) => ({ role, trusted })),
    [
      { role: 'administrator', trusted: true },
      { role: 'dev', trusted: true },
    ]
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

test('nobody but the administrator moves Dev in the workspace', async () => {
  const other = { ...adminAuth(facts, turn), principalId: 'someone' }
  await assert.rejects(run('channels', {}, other), /Solo l'amministratore/u)
  await assert.rejects(run('channels', {}, null), /Solo l'amministratore/u)
})

test('a dispatch for a channel of a client space is refused before any Board read', async () => {
  const { createDispatch } = await import('../../lib/dev-agent/records.ts')
  const input = { kind: 'message', threadId: 'altrove', messageId: 'altrove', channel: aurora, adminUserId: facts.adminUserId }
  const { status } = await prepareDispatch(db, {}, await createDispatch(db, input), facts)
  assert.equal(status, 'refused')
})
