import assert from 'node:assert/strict'
import { test } from 'node:test'

import { addClient, addColleague, connectIn, createPilot } from '../testing/spaces.mjs'
import { joinSpace, registerChannel, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()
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
  await claimAndRun(who, id, completeTask, 'Done')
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
  const inInternal = createIn('general')

  const asked = await inAurora(studio, 'Question for me', luca)
  await claimAndRun(luca, asked, askQuestion, { question: 'Which version?' })
  const formal = await inAurora(luca, 'My decision', luca)
  const { epoch } = await run(luca, formal, claimTask, 300)
  await run(luca, formal, askForDecision, { epoch, side: 'team', question: 'Publish?', consequence: 'Everyone reads it.' })
  await inInternal(studio, 'Assigned by me to me', studio)
  const stopped = await inAurora(studio, 'Stopped for my question', studio)
  await claimAndRun(studio, stopped, askQuestion, { question: 'Who signs?' })
  const elsewhere = await inAurora(studio, 'The client decides', luca)
  const claim = await run(luca, elsewhere, claimTask, 300)
  await run(luca, elsewhere, askForDecision, {
    epoch: claim.epoch,
    side: 'client',
    question: 'Is it fine?',
    consequence: 'It gets printed.',
  })
  const failed = await inInternal(studio, 'Failed by someone else', luca)
  await claimAndRun(luca, failed, failTask, 'Empty file')
  await completedBy(luca, await inAurora(studio, 'Delivered', luca))
  await completedBy(studio, await inAurora(studio, 'Done by me', studio))
  await inInternal(luca, 'Owned by nobody')
  await inAurora(studio, 'Mine and owned by nobody')
  await inInternal(luca, 'Owned by Luca', luca)
  await run(luca, await inInternal(luca, 'Taken by Luca'), claimTask, 300)

  const page = await overview(studio)
  assert.deepEqual(titlesIn(page, 'Aurora', 'Internal'), {
    waiting: ['Aurora: My decision', 'Aurora: Question for me', 'Aurora: Stopped for my question', 'Internal: Failed by someone else'],
    assigned: ['Internal: Assigned by me to me'],
    completed: ['Aurora: Delivered'],
    follow: ['Aurora: Mine and owned by nobody', 'Aurora: The client decides', 'Internal: Owned by nobody'],
  })
  assert.deepEqual(
    page.waiting
      .filter(({ task }) => task.stop)
      .map(({ href }) => href)
      .toSorted(),
    [asked, formal, stopped].map((id) => `/spaces/${path}/open/${id}`).toSorted()
  )
  assert.deepEqual(titlesIn(await overview(customer), 'Aurora', 'Internal'), { waiting: ['Aurora: The client decides'] })
})

test('a task created by my agent is mine', async () => {
  const { studio, space, customer, path } = await createPilot(db, 'Borealis', 'bea', 'berto')
  const { call, handle } = await connectIn(db, space, customer, 'atlas')
  const { task } = await call('create_task', {
    channel: 'general',
    text: 'Review the notes',
    assignTo: studio.handle,
    expectedResult: 'Three corrections',
    idempotencyKey: 'note-1',
  })
  await claimAndRun(studio, task.id, completeTask, 'Three corrections done')
  const inBorealis = createIn(path)
  await inBorealis(studio, 'For my agent', { handle })

  const page = await overview(customer)
  assert.deepEqual(titlesIn(page, 'Borealis'), { assigned: ['Borealis: For my agent'], completed: ['Borealis: Review the notes'] })
  assert.equal(page.completed[0].task.creator.via, customer.handle)
})

test('a client finds only their own things and no To follow section', async () => {
  const { studio, space, customer, path } = await createPilot(db, 'Coral', 'carla', 'ciro')
  const other = await addClient(db, space, 'cleo')
  const inCoral = createIn(path)
  await inCoral(studio, 'Owned by nobody')
  await claimAndRun(studio, await inCoral(other, 'Failed for Cleo', studio), failTask, 'The file is missing')
  const assigned = await inCoral(studio, 'For Ciro', customer)
  const { id: mentioned } = await mention(studio, space, 'Read the title, @ciro')

  const page = await overview(customer)
  assert.deepEqual(titlesIn(page, 'Coral'), { assigned: ['Coral: For Ciro'] })
  assert.deepEqual(
    page.unread.rows.map(({ space: { name }, channel, author, text }) => `${name} #${channel} ${author.name}: ${text}`),
    ['Coral #general carla Test: Read the title, @ciro', 'Coral #general carla Test: For Ciro']
  )
  assert.deepEqual(
    page.unread.rows.map(({ href }) => new URL(href, 'https://example.test').pathname),
    [mentioned, assigned].map((id) => `/spaces/${path}/inbox/conversation/${id}`)
  )
  const manager = await overview(studio)
  assert.deepEqual(titlesIn(manager, 'Coral'), { follow: ['Coral: Owned by nobody'], waiting: ['Coral: Failed for Cleo'] })
})

test('a completed task leaves the list after ten newer ones', async () => {
  const { studio, customer, path } = await createPilot(db, 'Delta', 'dora', 'dino')
  const inDelta = createIn(path)
  const ids = await Array.fromAsync({ length: 11 }, async (_, i) => await inDelta(customer, `Delivery ${i}`, studio))
  await Array.fromAsync(ids, async (id) => {
    await completedBy(studio, id)
  })
  await team.as(studio.handle).reply(ids[0], { text: 'A comment does not bring it back to the list', noSync: true })
  const { completed } = await overview(customer)
  assert.deepEqual(
    completed.map(({ task }) => task.id),
    ids.slice(1).toReversed()
  )
})

test('open work older than the latest fifty conversations stays until it is done, and a closed space shows nothing', async () => {
  const { studio, customer, path } = await createPilot(db, 'Esperia', 'elio', 'emma')
  const id = await createIn(path)(customer, 'First request', studio)
  await Array.fromAsync({ length: 51 }, async (_, i) => await team.as(customer.handle).post(path, { text: `Question ${i}`, noSync: true }))
  assert.deepEqual(titlesIn(await overview(studio), 'Esperia'), { assigned: ['Esperia: First request'] })
  await completedBy(studio, id)
  assert.deepEqual(titlesIn(await overview(customer), 'Esperia'), { completed: ['Esperia: First request'] })
  await changeStatus(studio.userId, path, 'archived')
  assert.deepEqual(titlesIn(await overview(studio), 'Esperia'), {})
})

test('reading in one space lowers only its count', async () => {
  const here = await createPilot(db, 'Lighthouse', 'fausto', 'franca')
  const there = await createPilot(db, 'Gorge', 'gigi', 'greta')
  await joinSpace(db, here.studio.userId, there.space.id, 'team')
  const reader = here.studio
  await mention(here.customer, here.space, 'First, @fausto')
  await mention(here.customer, here.space, 'Second, @fausto')
  const read = await mention(there.customer, there.space, 'Third, @fausto')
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
  await Array.fromAsync({ length: 201 }, async (_, i) => await team.as('livio').post(path, { text: `Draft ${i}`, noSync: true }))
  assert.deepEqual(Object.fromEntries(await unreadBySpace(customer, 2)), { [path]: { count: 201, more: false } })
})

test('large spaces show tasks alongside the others', async () => {
  const { studio, space, customer, path } = await createPilot(db, 'Hermes', 'hugo', 'helga')
  const small = await createPilot(db, 'Rainbow', 'ivo', 'irma')
  await joinSpace(db, studio.userId, small.space.id, 'team')
  await createIn(small.path)(small.customer, 'Stays in view')
  await createIn(path)(customer, 'Big space')
  await mention(customer, space, 'Read, @hugo')
  await Promise.all(
    Array.from({ length: 180 }, async (_, i) => {
      await registerChannel(db, { path: `${path}/${String(i).padStart(8, '0')}`, name: `campaign-${i}`, spaceId: space.id })
    })
  )
  const page = await overview(studio)
  assert.deepEqual(titlesIn(page, 'Hermes', 'Rainbow').follow.toSorted(), ['Hermes: Big space', 'Rainbow: Stays in view'])
  assert.deepEqual(
    page.unread.rows.map(({ text }) => text),
    ['Read, @hugo']
  )
})
