import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { INTERNAL, INTERNO } from '../spaces/identity.ts'
import { ADMIN, storeClaim } from '../testing/claims.mjs'
import { createPilot } from '../testing/spaces.mjs'
import * as setUp from '../testing/workspace.mjs'
import { channelAccess, INTERNAL_SCOPE } from './visibility.ts'

const { channelPathOf, createMember, joinSpace } = setUp
const { db, team } = await setUp.testWorkspace({ sharedBoard: true })
const { addToChannel, archiveChannel, channelsForManager, openChannel, removeFromChannel, restoreChannel } = await import('./manage.ts')
const { membership } = await import('../spaces/access.ts')
const { removeMember } = await import('../spaces/manage.ts')
const manager = await createMember(db, 'gestrice', { manager: true })
const taken = { ok: false, reason: 'name_taken' }

const readableBy = async (userId, spaceId = INTERNAL) => {
  const { channels } = await channelAccess(db, userId, { organizationId: spaceId })
  return channels.map(({ name }) => name)
}

const reads = async (userId, name, spaceId) => {
  const names = await readableBy(userId, spaceId)
  return names.includes(name)
}

const open = async (space, name, userId, isPrivate = true) => {
  const { channel } = await openChannel(space, name, { userId, isPrivate })
  return channel
}

test('a new channel gets a path nobody can guess from its name', async () => {
  const { space } = await createPilot(db, 'Cobalto', 'rita', 'ivo')
  const paths = await Array.fromAsync([true, false], async (isPrivate, i) => {
    const inInterno = await open(INTERNO, `segreto-${i}`, manager, isPrivate)
    const inSpace = await open(space, `segreto-${i}`, 'user-rita', isPrivate)
    assert.match(inInterno.path, /^generale\/[a-f0-9]{8}$/u)
    assert.match(inSpace.path, new RegExp(`^${space.path}/[a-f0-9]{8}$`, 'u'))
    return [inInterno.path, inSpace.path]
  })
  assert.equal(new Set(paths.flat()).size, 4)
})

test('a name taken by a public, a private or an archived channel is refused the same way', async () => {
  const owner = await createMember(db, 'owner')
  const colleague = { userId: await createMember(db, 'colleague'), isPrivate: false }
  await openChannel(INTERNO, 'pubblico', { userId: owner, isPrivate: false })
  await openChannel(INTERNO, 'privato', { userId: owner, isPrivate: true })
  const old = await openChannel(INTERNO, 'vecchio', { userId: owner, isPrivate: false })
  await setUp.archiveChannel(db, old.channel.path)
  const answers = await Promise.all(['pubblico', 'privato', 'vecchio'].map(async (name) => await openChannel(INTERNO, name, colleague)))
  assert.deepEqual(answers, [taken, taken, taken])
  assert.deepEqual(await openChannel(INTERNO, 'generale', { userId: owner, isPrivate: true }), taken)
})

test('a Board failure leaves no channel behind', async () => {
  const owner = await createMember(db, 'unlucky')
  const failure = mock.method(team, 'createChannel', async () => {
    await Promise.resolve()
    throw new Error('Board down')
  })
  await assert.rejects(openChannel(INTERNO, 'riprova', { userId: owner, isPrivate: true }), /Board down/u)
  failure.mock.restore()
  assert.equal(await channelPathOf(db, INTERNAL, 'riprova'), undefined)
  const { path } = await open(INTERNO, 'riprova', owner, false)
  const access = await channelAccess(db, owner, INTERNAL_SCOPE)
  assert.deepEqual(access.named('riprova'), { path, name: 'riprova', isPrivate: false, space: INTERNAL })
})

test('a client cannot open a private channel', async () => {
  const { space, customer, studio } = await createPilot(db)
  const asClient = { ...space, side: 'client' }
  assert.deepEqual(await openChannel(asClient, 'riservato', { userId: customer.userId, isPrivate: true }), {
    ok: false,
    reason: 'team_only',
  })
  await open(space, 'riservato', studio.userId)
  assert.deepEqual(await readableBy(customer.userId, space.id), ['generale'])
})

test('a Team member adds people of either side; a client added to the channel cannot', async () => {
  const { space, studio, customer } = await createPilot(db, 'Ambra', 'olga', 'piero')
  const luca = await createMember(db, 'luca')
  await joinSpace(db, luca, space.id, 'team')
  await createMember(db, 'estranea')
  const asClient = await membership(db, customer.userId, space.path)
  await open(space, 'bozze', studio.userId)

  const unknown = { ok: false, reason: 'not_found' }
  assert.deepEqual(await addToChannel(luca, space, 'bozze', 'luca'), unknown)
  assert.deepEqual(await addToChannel(studio.userId, space, 'inesistente', 'luca'), unknown)
  assert.deepEqual(await addToChannel(studio.userId, space, 'generale', 'luca'), unknown)
  assert.deepEqual(await addToChannel(studio.userId, INTERNO, 'bozze', 'luca'), unknown)

  assert.deepEqual(await addToChannel(studio.userId, space, 'bozze', 'luca'), { ok: true })
  assert.deepEqual(await addToChannel(luca, space, 'bozze', 'piero'), { ok: true })
  assert.deepEqual(await readableBy(customer.userId, space.id), ['bozze', 'generale'])
  assert.deepEqual(await addToChannel(customer.userId, asClient, 'bozze', 'estranea'), { ok: false, reason: 'team_only' })
  assert.deepEqual(await addToChannel(luca, space, 'bozze', 'estranea'), { ok: false, reason: 'not_in_space' })
  assert.deepEqual(await addToChannel(luca, space, 'bozze', 'olga'), { ok: false, reason: 'already_in' })
})

test('the creator and the manager remove anyone, anyone leaves, nobody else removes', async () => {
  const people = await Array.fromAsync(['ada', 'bice', 'carlo', 'dino'], async (handle) => await createMember(db, handle))
  const [ada, bice, carlo] = people
  const asManager = await membership(db, manager, INTERNAL)
  const asMember = await membership(db, ada, INTERNAL)
  await open(INTERNO, 'piano', ada)
  await Array.fromAsync(['bice', 'carlo', 'dino'], async (handle) => {
    assert.deepEqual(await addToChannel(ada, asMember, 'piano', handle), { ok: true })
  })
  const inside = async () => {
    const seen = await Promise.all(people.map(async (userId) => await readableBy(userId)))
    return ['ada', 'bice', 'carlo', 'dino'].filter((_, i) => seen[i].includes('piano'))
  }

  await assert.rejects(removeFromChannel(bice, asMember, 'piano', 'carlo'), /Solo chi ha creato il canale e il gestore/u)
  await assert.rejects(removeFromChannel('user-olga', asMember, 'piano', 'carlo'), /Canale non trovato/u)
  assert.deepEqual(await removeFromChannel(ada, asMember, 'piano', 'carlo'), { left: false, stopped: true })
  assert.deepEqual(await inside(), ['ada', 'bice', 'dino'])
  await assert.rejects(removeFromChannel(carlo, asMember, 'piano', 'dino'), /Canale non trovato/u)
  assert.equal(await reads(manager, 'piano'), false)
  assert.deepEqual(await removeFromChannel(manager, asManager, 'piano', 'dino'), { left: false, stopped: true })
  assert.deepEqual(await removeFromChannel(bice, asMember, 'piano', 'bice'), { left: true, stopped: true })
  assert.deepEqual(await inside(), ['ada'])
  await assert.rejects(removeFromChannel(manager, asManager, 'piano', 'dino'), /Nessuna persona con handle dino in questo canale/u)
  assert.deepEqual(await removeFromChannel(manager, asManager, 'piano', 'ada'), { left: false, stopped: true })
  assert.deepEqual(await inside(), [])
})

test('whoever goes out of a private channel leaves its open tasks without assignee and keeps those of the other channels', async () => {
  const elio = await createMember(db, 'elio')
  const fara = await createMember(db, 'fara')
  const space = await membership(db, elio, INTERNAL)
  const { path } = await open(INTERNO, 'conti', elio)
  const { path: other } = await open(INTERNO, 'altri-conti', elio)
  await Array.fromAsync(['conti', 'altri-conti'], async (name) => await addToChannel(elio, space, name, 'fara'))
  const { principal } = await team.me()
  const channels = [path, other, 'generale']
  const tasks = await Array.fromAsync(channels, async (channel) => {
    const { task } = await team.tasks.create(channel, { text: 'Controlla il totale', for: `${principal}+fara` })
    return task.id
  })
  const reminders = await Array.fromAsync(channels, async (channel) => {
    const { id } = await team.as('fara').schedule(channel, { text: 'Promemoria', in: '1d' })
    return id
  })
  assert.deepEqual(await removeFromChannel(fara, space, 'conti', 'fara'), { left: true, stopped: true })
  const assignees = await Array.fromAsync(tasks, async (id) => {
    const { message } = await team.thread(id)
    return message.task.for?.split('+').at(-1) ?? null
  })
  assert.deepEqual(assignees, [null, 'fara', 'fara'])
  const schedules = await team.schedules({})
  assert.deepEqual(
    reminders.map((id) => schedules.some((schedule) => schedule.id === id)),
    [false, true, true]
  )
})

test('a task Dev is working on goes back without assignee when the administrator goes out of the channel', async () => {
  await createMember(db, 'livia')
  const space = await membership(db, ADMIN, INTERNAL)
  const { path } = await open(INTERNO, 'rilascio', ADMIN)
  await addToChannel(ADMIN, space, 'rilascio', 'livia')
  const { principal } = await team.me()
  const { task } = await team.tasks.create(path, { text: 'Prepara il rilascio', for: `${principal}+dev` })
  const { epoch, token, until } = await team.as('dev').tasks.claim(task.id)
  await storeClaim(db, { taskId: task.id, epoch, token, until: new Date(until) })
  assert.deepEqual(await removeFromChannel(ADMIN, space, 'rilascio', 'admin'), { left: true, stopped: true })
  const { message } = await team.thread(task.id)
  assert.equal(message.task.state, 'ready')
  assert.equal(message.task.for ?? null, null)
})

test('the channel survives its creator, and a new invitation does not give it back', async () => {
  const gaia = await createMember(db, 'gaia')
  const hugo = await createMember(db, 'hugo')
  await createMember(db, 'iris')
  const space = await membership(db, gaia, INTERNAL)
  await open(INTERNO, 'lascito', gaia)
  await addToChannel(gaia, space, 'lascito', 'hugo')
  assert.equal(await removeMember(manager, INTERNAL, gaia), true)
  await joinSpace(db, gaia, INTERNAL, 'team')
  assert.equal(await reads(gaia, 'lascito'), false)
  assert.equal(await reads(hugo, 'lascito'), true)
  assert.deepEqual(await addToChannel(hugo, space, 'lascito', 'iris'), { ok: true })
  await assert.rejects(removeFromChannel(gaia, space, 'lascito', 'iris'), /Canale non trovato/u)
  await assert.rejects(removeFromChannel(hugo, space, 'lascito', 'iris'), /Solo chi ha creato/u)
})

test('only the manager archives and restores, never #generale, in every space', async () => {
  const { space: aurora, studio } = await createPilot(db, 'Zaffiro', 'nives', 'quinto')
  const colleague = await createMember(db, 'remo')
  await joinSpace(db, colleague, aurora.id, 'team')
  const interno = await membership(db, manager, INTERNAL)
  const places = [
    [interno, manager],
    [aurora, studio.userId],
  ]
  await Array.fromAsync(places, async ([space, userId]) => {
    const asColleague = await membership(db, colleague, space.path)
    const { path } = await open(space, 'fine', colleague)
    const { id } = await team.as('remo').schedule(path, { text: 'Promemoria', in: '1d' })
    await assert.rejects(archiveChannel(colleague, asColleague, 'fine'), /Operazione riservata al gestore/u)
    await assert.rejects(restoreChannel(asColleague, 'fine'), /Operazione riservata al gestore/u)
    await assert.rejects(archiveChannel(userId, space, 'generale'), /#generale non si può archiviare/u)
    await assert.rejects(archiveChannel(userId, space, 'inesistente'), /Canale non trovato/u)
    await assert.rejects(restoreChannel(space, 'fine'), /Questo canale non è archiviato/u)
    assert.deepEqual(await archiveChannel(userId, space, 'fine'), { stopped: true })
    assert.equal(await reads(colleague, 'fine', space.id), false)
    const schedules = await team.schedules({})
    assert.equal(
      schedules.some((schedule) => schedule.id === id),
      false
    )
    await assert.rejects(removeFromChannel(userId, space, 'fine', 'remo'), /Canale non trovato/u)
    await restoreChannel(space, 'fine')
    assert.equal(await reads(colleague, 'fine', space.id), true)
    assert.equal(await reads(userId, 'fine', space.id), false)
  })
})

test('the manager sees the private channels they are not in, with people and task titles, and none of the text after the first line', async () => {
  const { space, studio } = await createPilot(db, 'Giada', 'silvia', 'tullio')
  const vera = await createMember(db, 'vera')
  await joinSpace(db, vera, space.id, 'team')
  const asTeam = await membership(db, vera, space.path)
  assert.deepEqual(await channelsForManager(space), { closed: [], archived: [] })

  const { path } = await open(space, 'trattativa', vera)
  await addToChannel(vera, asTeam, 'trattativa', 'tullio')
  await open(space, 'aperto', vera, false)
  await open(space, 'vuoto', vera)
  await removeFromChannel(vera, asTeam, 'vuoto', 'vera')
  const { principal } = await team.me()
  const text = `Chiedi a @[${principal}+tullio] il listino\nSconto massimo riservato`
  const { task } = await team.as('vera').tasks.create(path, { text, for: `${principal}+tullio` })
  const { task: done } = await team.as('vera').tasks.create(path, { text: 'Già chiuso' })
  await team.as('vera').tasks.cancel(done.id, 'Non serve')
  await team.as('vera').tasks.create(space.path, { text: 'Nel canale pubblico' })
  const { path: old } = await open(space, 'dismesso', vera)
  await team.as('vera').tasks.create(old, { text: 'Rimasto indietro\nNota riservata' })
  await archiveChannel(studio.userId, space, 'dismesso')
  assert.deepEqual(await readableBy(studio.userId, space.id), ['aperto', 'generale'])

  const { closed, archived } = await channelsForManager(space)
  assert.deepEqual(closed, [
    {
      name: 'trattativa',
      owner: 'vera',
      members: [
        { handle: 'vera', name: 'vera Test', side: 'team' },
        { handle: 'tullio', name: 'tullio Test', side: 'client' },
      ],
      tasks: [{ id: task.id, title: 'Chiedi a @tullio il listino', state: 'ready', assignee: 'tullio' }],
    },
    { name: 'vuoto', owner: 'vera', members: [], tasks: [] },
  ])
  const [{ archivedAt, ...retired }] = archived
  assert.ok(archivedAt instanceof Date)
  assert.deepEqual(retired, { name: 'dismesso', isPrivate: true, archivedBy: 'silvia', openTasks: 1 })
  assert.equal(archived.length, 1)
  assert.doesNotMatch(JSON.stringify({ closed, archived }), /riservat/u)
})
