import assert from 'node:assert/strict'
import { test } from 'node:test'

import { addClient, addColleague, connectIn, createPilot } from '../testing/spaces.mjs'
import { joinSpace, registerChannel, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })
const { overview, unreadBySpace } = await import('./overview.ts')
const { withExactMentions } = await import('./directory.ts')
const { changeStatus } = await import('./manage.ts')
const { taskFor } = await import('../tasks/actor.ts')
const { askForDecision, askQuestion, assignTask, claimTask, completeTask, failTask } = await import('../tasks/commands.ts')

const run = async (who, id, change, ...input) => {
  const { actor, root } = await taskFor(who, id)
  return await change(actor, root, ...input)
}

const mention = async (who, space, text) => {
  const exact = await withExactMentions(text, space, { path: space.path, isPrivate: false })
  return await team.as(who.handle).post(space.path, { text: exact, noSync: true })
}

const createIn = (channel) => async (who, text, assignee) => {
  const { task } = await team.as(who.handle).tasks.create(channel, { text })
  if (assignee) {
    await run(who, task.id, assignTask, assignee.handle)
  }
  return task.id
}

const claimAndRun = async (who, id, change, ...input) => {
  await run(who, id, claimTask, 300)
  await run(who, id, change, ...input)
}

const completedBy = async (who, id) => {
  await claimAndRun(who, id, completeTask, 'Fatto')
}

const GROUPS = ['waiting', 'assigned', 'completed', 'follow']

const titlesIn = (page, ...names) =>
  Object.fromEntries(
    GROUPS.flatMap((group) => {
      const rows = page[group].filter(({ space }) => names.includes(space.name)).map(({ space, title }) => `${space.name}: ${title}`)
      return rows.length ? [[group, rows.toSorted()]] : []
    })
  )

test('each task appears once, in the first group that needs me', async () => {
  const { studio, space, customer, path } = await createPilot(db, 'Aurora', 'giulia', 'anna')
  const luca = await addColleague(db, space, 'luca')
  const inAurora = createIn(path)
  const inInterno = createIn('generale')

  const asked = await inAurora(studio, 'Domanda a me', luca)
  await claimAndRun(luca, asked, askQuestion, { question: 'Quale versione?' })
  const formal = await inAurora(luca, 'Decisione mia', luca)
  const { epoch } = await run(luca, formal, claimTask, 300)
  await run(luca, formal, askForDecision, { epoch, side: 'team', question: 'Pubblico?', consequence: 'Lo leggono tutti.' })
  await inInterno(studio, 'Assegnato da me a me', studio)
  const stopped = await inAurora(studio, 'Fermo per la mia domanda', studio)
  await claimAndRun(studio, stopped, askQuestion, { question: 'Chi firma?' })
  const elsewhere = await inAurora(studio, 'Decide il cliente', luca)
  const claim = await run(luca, elsewhere, claimTask, 300)
  await run(luca, elsewhere, askForDecision, {
    epoch: claim.epoch,
    side: 'client',
    question: 'Va bene?',
    consequence: 'Si stampa.',
  })
  const failed = await inInterno(studio, 'Fallito da un altro', luca)
  await claimAndRun(luca, failed, failTask, 'File vuoto')
  await completedBy(luca, await inAurora(studio, 'Consegnato', luca))
  await completedBy(studio, await inAurora(studio, 'Fatto da me', studio))
  await inInterno(luca, 'Di nessuno')
  await inAurora(studio, 'Mio e di nessuno')
  await inInterno(luca, 'Di Luca', luca)
  await run(luca, await inInterno(luca, 'Preso da Luca'), claimTask, 300)

  const page = await overview(studio)
  assert.deepEqual(titlesIn(page, 'Aurora', 'Interno'), {
    waiting: ['Aurora: Decisione mia', 'Aurora: Domanda a me', 'Aurora: Fermo per la mia domanda', 'Interno: Fallito da un altro'],
    assigned: ['Interno: Assegnato da me a me'],
    completed: ['Aurora: Consegnato'],
    follow: ['Aurora: Decide il cliente', 'Aurora: Mio e di nessuno', 'Interno: Di nessuno'],
  })
  assert.deepEqual(
    page.waiting
      .filter(({ task }) => task.stop)
      .map(({ href }) => href)
      .toSorted(),
    [asked, formal, stopped].map((id) => `/spazi/${path}/apri/${id}`).toSorted()
  )
  assert.deepEqual(titlesIn(await overview(customer), 'Aurora', 'Interno'), { waiting: ['Aurora: Decide il cliente'] })
})

test('a task created by my agent is mine', async () => {
  const { studio, space, customer, path } = await createPilot(db, 'Boreale', 'bea', 'berto')
  const { call, handle } = await connectIn(db, space, customer, 'atlante')
  const { task } = await call('create_task', {
    channel: 'generale',
    text: 'Rivedere le note',
    assignTo: studio.handle,
    expectedResult: 'Tre correzioni',
    idempotencyKey: 'note-1',
  })
  await claimAndRun(studio, task.id, completeTask, 'Tre correzioni fatte')
  const inBoreale = createIn(path)
  await inBoreale(studio, 'Per il mio agente', { handle })

  const page = await overview(customer)
  assert.deepEqual(titlesIn(page, 'Boreale'), { assigned: ['Boreale: Per il mio agente'], completed: ['Boreale: Rivedere le note'] })
  assert.equal(page.completed[0].task.creator.via, customer.handle)
})

test('a client finds only their own things and no Da seguire', async () => {
  const { studio, space, customer, path } = await createPilot(db, 'Corallo', 'carla', 'ciro')
  const other = await addClient(db, space, 'cleo')
  const inCorallo = createIn(path)
  await inCorallo(studio, 'Di nessuno')
  await claimAndRun(studio, await inCorallo(other, 'Fallito per Cleo', studio), failTask, 'Manca il file')
  const assigned = await inCorallo(studio, 'Per Ciro', customer)
  const { id: mentioned } = await mention(studio, space, 'Leggi il titolo, @ciro')

  const page = await overview(customer)
  assert.deepEqual(titlesIn(page, 'Corallo'), { assigned: ['Corallo: Per Ciro'] })
  assert.deepEqual(
    page.unread.rows.map(({ space: { name }, channel, author, text }) => `${name} #${channel} ${author.name}: ${text}`),
    ['Corallo #generale carla Test: Leggi il titolo, @ciro', 'Corallo #generale carla Test: Per Ciro']
  )
  assert.deepEqual(
    page.unread.rows.map(({ href }) => new URL(href, 'https://example.test').pathname),
    [mentioned, assigned].map((id) => `/spazi/${path}/posta/conversazione/${id}`)
  )
  const manager = await overview(studio)
  assert.deepEqual(titlesIn(manager, 'Corallo'), { follow: ['Corallo: Di nessuno'], waiting: ['Corallo: Fallito per Cleo'] })
})

test('a completed task leaves the list after ten newer ones', async () => {
  const { studio, customer, path } = await createPilot(db, 'Delta', 'dora', 'dino')
  const inDelta = createIn(path)
  const ids = await Array.fromAsync({ length: 11 }, async (_, i) => await inDelta(customer, `Consegna ${i}`, studio))
  await Array.fromAsync(ids, async (id) => {
    await completedBy(studio, id)
  })
  await team.as(studio.handle).reply(ids[0], { text: 'Un commento non la riporta in lista', noSync: true })
  const { completed } = await overview(customer)
  assert.deepEqual(
    completed.map(({ task }) => task.id),
    ids.slice(1).toReversed()
  )
})

test('open work older than the latest fifty conversations stays until it is done, and a closed space shows nothing', async () => {
  const { studio, customer, path } = await createPilot(db, 'Esperia', 'elio', 'emma')
  const id = await createIn(path)(customer, 'Prima richiesta', studio)
  await Array.fromAsync({ length: 51 }, async (_, i) => await team.as(customer.handle).post(path, { text: `Domanda ${i}`, noSync: true }))
  assert.deepEqual(titlesIn(await overview(studio), 'Esperia'), { assigned: ['Esperia: Prima richiesta'] })
  await completedBy(studio, id)
  assert.deepEqual(titlesIn(await overview(customer), 'Esperia'), { completed: ['Esperia: Prima richiesta'] })
  await changeStatus(studio.userId, path, 'archived')
  assert.deepEqual(titlesIn(await overview(studio), 'Esperia'), {})
})

test('reading in one space lowers only its count', async () => {
  const here = await createPilot(db, 'Faro', 'fausto', 'franca')
  const there = await createPilot(db, 'Gora', 'gigi', 'greta')
  await joinSpace(db, here.studio.userId, there.space.id, 'team')
  const reader = here.studio
  await mention(here.customer, here.space, 'Primo, @fausto')
  await mention(here.customer, here.space, 'Secondo, @fausto')
  const read = await mention(there.customer, there.space, 'Terzo, @fausto')
  assert.deepEqual(Object.fromEntries(await unreadBySpace(reader)), {
    [here.path]: { count: 2, more: false },
    [there.path]: { count: 1, more: false },
  })
  await team.as(reader.handle).inbox.mark(read.id)
  assert.deepEqual(Object.fromEntries(await unreadBySpace(reader)), { [here.path]: { count: 2, more: false } })
})

test('the unread count of a space includes messages beyond the first two hundred', async () => {
  const { customer, path } = await createPilot(db, 'Lario', 'livio', 'lina')
  const reader = team.as(customer.handle)
  await reader.inbox.follow({ channel: path })
  await Array.fromAsync({ length: 201 }, async (_, i) => await team.as('livio').post(path, { text: `Bozza ${i}`, noSync: true }))
  assert.deepEqual(Object.fromEntries(await unreadBySpace(customer, 2)), { [path]: { count: 201, more: false } })
})

test('large spaces show tasks alongside the others', async () => {
  const { studio, space, customer, path } = await createPilot(db, 'Hermes', 'hugo', 'helga')
  const small = await createPilot(db, 'Iride', 'ivo', 'irma')
  await joinSpace(db, studio.userId, small.space.id, 'team')
  await createIn(small.path)(small.customer, 'Resta in vista')
  await createIn(path)(customer, 'Grande spazio')
  await mention(customer, space, 'Leggi, @hugo')
  await Promise.all(
    Array.from({ length: 180 }, async (_, i) => {
      await registerChannel(db, { path: `${path}/${String(i).padStart(8, '0')}`, name: `campagna-${i}`, spaceId: space.id })
    })
  )
  const page = await overview(studio)
  assert.deepEqual(titlesIn(page, 'Hermes', 'Iride').follow.toSorted(), ['Hermes: Grande spazio', 'Iride: Resta in vista'])
  assert.deepEqual(
    page.unread.rows.map(({ text }) => text),
    ['Leggi, @hugo']
  )
})
