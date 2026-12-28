import assert from 'node:assert/strict'
import { test } from 'node:test'

import { addColleague, connectIn, createPilot } from '../testing/spaces.mjs'
import {
  createMember,
  INTERNO,
  joinChannel,
  leaveChannel,
  makePrivate,
  registerChannel,
  sessionOf,
  testWorkspace,
} from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })
await registerChannel(db, { path: 'generale/0a1b2c3d', name: 'cantiere' })
const manager = { userId: await createMember(db, 'dora', { manager: true }), handle: 'dora' }

const step = (key, project) => ({
  key,
  text: `Compito ${key}`,
  expected: '',
  project,
  priority: 'normal',
  due: '',
  needs: [],
  assignee: null,
})

test('a task list reads the tasks of a channel or of a project', async () => {
  const { planTasks } = await import('./web.ts')
  const { taskList } = await import('./queries.ts')
  const session = await sessionOf({ userId: await createMember(db, 'teo'), handle: 'teo' })
  const steps = ['a', 'b', 'c', 'd', 'e'].map((key) => step(key, key < 'd' ? 'Aurora' : 'Borea'))
  await planTasks({ channel: 'cantiere', clientId: 'plan-cantiere', steps }, session)
  const all = await taskList(session, { channel: session.access.named('cantiere') })
  assert.deepEqual(
    all.items.map(({ text }) => text).toSorted(),
    steps.map(({ text }) => text)
  )
  assert.deepEqual(new Set(all.items.map(({ channel }) => channel)), new Set(['cantiere']))
  assert.equal(all.next, null)
  const aurora = await taskList(session, { project: 'Aurora' })
  assert.deepEqual(aurora.items.map(({ text }) => text).toSorted(), ['Compito a', 'Compito b', 'Compito c'])
})

test('a stopped or failed task that names nobody waits for whoever created it, in person or through an agent, and one of Dev for the manager', async () => {
  const { taskList } = await import('./queries.ts')
  const member = async (handle, options) => ({ userId: await createMember(db, handle, options), handle })
  const [author, colleague] = [await member('iris'), await member('vito')]
  const { handle: agent } = await connectIn(db, INTERNO, author, 'bozze')
  await registerChannel(db, { path: 'collaudo', name: 'collaudo' })
  const settle = {
    ready: async () => {},
    blocked: async (claim) => await claim.block('Quale sezione?', { kind: 'needs_input' }),
    failed: async (claim) => await claim.fail('Non riesco'),
  }
  await Array.fromAsync([author.handle, agent, 'dev'], async (creator) => {
    await Array.fromAsync(Object.entries(settle), async ([state, close]) => {
      const { task } = await team.as(creator).tasks.create('collaudo', { text: `${creator} ${state}` })
      if (state !== 'ready') {
        await close(await team.as(colleague.handle).tasks.claim(task.id))
      }
    })
  })
  const waitingFor = async (viewer) => {
    const session = await sessionOf(viewer)
    const { items } = await taskList(session, { channel: session.access.named('collaudo') })
    return items
      .filter((task) => task.waitsForYou)
      .map(({ text }) => text)
      .toSorted()
  }
  assert.deepEqual(
    await waitingFor(author),
    [author.handle, agent].flatMap((creator) => [`${creator} blocked`, `${creator} failed`]).toSorted()
  )
  assert.deepEqual(await waitingFor(colleague), [])
  assert.deepEqual(await waitingFor(manager), ['dev blocked', 'dev failed'])
})

test('a task waits for the person named, not for whoever created it', async () => {
  const { taskList } = await import('./queries.ts')
  const { readThread, threadPage } = await import('../messages/queries.ts')
  const { taskFor } = await import('./actor.ts')
  const { askForDecision, askQuestion, claimTask } = await import('./commands.ts')
  const { answerDecision } = await import('./decision-answer.ts')
  const member = async (handle, options) => ({ userId: await createMember(db, handle, options), handle })
  const [author, colleague] = [await member('nives'), await member('ezio')]
  const run = async (who, id, change, ...input) => {
    const { actor, root } = await taskFor(who, id)
    return await change(actor, root, ...input)
  }
  const channel = 'approvazioni'
  await registerChannel(db, { path: channel, name: channel })
  const claimedTask = async (text) => {
    const { task } = await team.as(author.handle).tasks.create(channel, { text })
    const { epoch } = await run(colleague, task.id, claimTask, 300)
    return { id: task.id, epoch }
  }
  const question = await claimedTask('Domanda')
  await run(colleague, question.id, askQuestion, { question: 'Quale sezione?' })
  const formal = await claimedTask('Decisione')
  const proposal = { epoch: formal.epoch, side: 'team', question: 'Pubblico i prezzi?', consequence: 'Li leggono tutti.' }
  const { decision } = await run(colleague, formal.id, askForDecision, proposal)

  const seen = async (viewer) => {
    const session = await sessionOf(viewer)
    const { items } = await taskList(session, { channel: session.access.named(channel) })
    return Object.fromEntries(items.map(({ text, stop, waitsForYou, blocked }) => [text, { stop, waitsForYou, blocked }]))
  }
  const asked = { stop: { kind: 'question', waitsFor: 'nives' }, blocked: { reason: 'Quale sezione?' } }
  const waiting = { stop: { kind: 'decision', waitsFor: 'dora' }, blocked: { reason: 'Pubblico i prezzi?' } }
  assert.deepEqual(await seen(author), {
    Domanda: { ...asked, waitsForYou: true },
    Decisione: { ...waiting, waitsForYou: false },
  })
  assert.deepEqual(await seen(manager), {
    Domanda: { ...asked, waitsForYou: false },
    Decisione: { ...waiting, waitsForYou: true },
  })

  const opened = async (viewer) => await readThread(await sessionOf(viewer), formal.id)
  const { task, decisions } = await opened(colleague)
  assert.deepEqual([task.can.ask, task.can.withdraw, task.can.frozen], [true, true, true])
  assert.equal(decisions.askedBy, `@${colleague.handle}`)
  assert.deepEqual(
    decisions.history.map(({ version, handle }) => [version, handle]),
    [[1, manager.handle]]
  )
  assert.deepEqual(
    decisions.sides.map(({ side, contact, reads }) => [side, contact.handle, reads]),
    [['team', manager.handle, true]]
  )
  const { decisions: read } = await opened(author)
  assert.deepEqual([read.history.length, read.sides], [1, []])
  const chip = async (viewer) => {
    const session = await sessionOf(viewer)
    const { items } = await threadPage(session, { path: channel })
    const { task: shown } = items.find(({ root }) => root.id === formal.id).root
    return [shown.stop.kind, shown.waitsForYou]
  }
  assert.deepEqual(await chip(manager), ['decision', true])
  assert.deepEqual(await chip(author), ['decision', false])

  const { task: next } = await team.as(author.handle).tasks.create(channel, { text: 'Dopo', needs: [question.id, formal.id] })
  const { dependencies } = await readThread(await sessionOf(author), next.id)
  assert.deepEqual(
    dependencies.map(({ stop }) => stop),
    [asked.stop, waiting.stop]
  )

  const { actor } = await taskFor(manager, formal.id)
  await answerDecision(actor, decision.id, decision.version, 'revise', 'Solo i totali')
  const revised = async (viewer) => {
    const { Decisione: row } = await seen(viewer)
    return [row.stop, row.waitsForYou]
  }
  const changes = { kind: 'proposal', waitsFor: null }
  assert.deepEqual(await revised(colleague), [changes, true])
  assert.deepEqual(await revised(author), [changes, false])
})

test('a preview offers no task action', async () => {
  const { taskList } = await import('./queries.ts')
  const { readThread } = await import('../messages/queries.ts')
  await registerChannel(db, { path: 'vetrina', name: 'vetrina' })
  const { task } = await team.as(manager.handle).tasks.create('vetrina', { text: 'Rivedere la copertina' })
  const claim = await team.as(manager.handle).tasks.claim(task.id)
  await claim.fail('Manca il file')
  const session = await sessionOf(manager)
  const channel = session.access.named('vetrina')
  const allowed = async (preview) => {
    const viewed = { ...session, preview }
    const [{ items }, thread] = await Promise.all([taskList(viewed, { channel }), readThread(viewed, task.id)])
    const offered = [items[0].can, thread.task.can].map((can) => Object.values(can).some(Boolean))
    return [...offered, thread.root.viewerMayEdit, items[0].waitsForYou]
  }
  assert.deepEqual(await allowed(false), [true, true, true, true])
  assert.deepEqual(await allowed(true), [false, false, false, false])
})

test('a task list across more channels than one Board grant combines all grants', async () => {
  const { taskList } = await import('./queries.ts')
  const member = { userId: await createMember(db, 'ugo'), handle: 'ugo' }
  await Promise.all(
    Array.from({ length: 180 }, async (_, i) => {
      const name = `practice-archive-client-${i}`
      await registerChannel(db, { path: name, name })
    })
  )
  const session = await sessionOf(member)
  const all = await taskList(session, {})
  const channel = await taskList(session, { channel: session.access.named('cantiere') })
  assert.equal(channel.items.length, 5)
  assert.ok(channel.items.every((task) => all.items.some((item) => item.id === task.id)))
})

test('the task board includes every task beyond the first five hundred', async () => {
  const { taskList } = await import('./queries.ts')
  const path = 'generale/ee0011ff'
  await registerChannel(db, { path, name: 'catalogo' })
  const author = team.as(manager.handle)
  const ids = await Array.fromAsync({ length: 501 }, async (_, i) => {
    const { task } = await author.tasks.create(path, { text: `Scheda ${i}` })
    return task.id
  })
  const session = await sessionOf(manager)
  const page = await taskList(session, { channel: session.access.named('catalogo') })
  assert.equal(page.items.length, ids.length)
  assert.deepEqual(new Set(page.items.map(({ id }) => id)), new Set(ids))
  assert.equal(page.next, null)
})

test('stopped decisions expose recovery permissions and sides to the manager and private-channel team members', async () => {
  const { taskFor } = await import('./actor.ts')
  const { askForDecision, claimTask } = await import('./commands.ts')
  const { readThread } = await import('../messages/queries.ts')
  const { space, studio, customer, path } = await createPilot(db, 'Borea', 'olga', 'clara')
  const colleague = await addColleague(db, space, 'mirko')
  const channel = `${path}/0f1e2d3c`
  await registerChannel(db, { path: channel, name: 'riservato', spaceId: space.id })
  await makePrivate(db, channel, studio.userId)
  await joinChannel(db, channel, studio.userId)
  await joinChannel(db, channel, colleague.userId)
  await joinChannel(db, channel, customer.userId)

  const { task } = await team.as(colleague.handle).tasks.create(channel, { text: 'Approvare la bozza' })
  const claimed = await taskFor(colleague, task.id)
  const { epoch } = await claimTask(claimed.actor, claimed.root, 300)
  const asked = await taskFor(colleague, task.id)
  await askForDecision(asked.actor, asked.root, {
    epoch,
    side: 'client',
    question: 'Confermi il testo?',
    consequence: 'Lo inviamo oggi.',
  })
  await leaveChannel(db, channel, customer.userId)

  const asManager = await readThread(await sessionOf(studio, path), task.id)
  assert.deepEqual([asManager.decisions.canManageAccess, asManager.decisions.canAddToChannel], [true, true])
  assert.deepEqual(
    asManager.decisions.sides.map(({ side, contact, reads }) => [side, contact?.handle ?? null, reads]),
    [
      ['team', studio.handle, true],
      ['client', customer.handle, false],
    ]
  )

  const asPreview = await readThread({ ...(await sessionOf(studio, path)), preview: true }, task.id)
  assert.deepEqual(
    [asPreview.decisions.canManageAccess, asPreview.decisions.canAddToChannel, asPreview.decisions.sides],
    [false, false, []]
  )

  const asColleague = await readThread(await sessionOf(colleague, path), task.id)
  assert.deepEqual([asColleague.decisions.canManageAccess, asColleague.decisions.canAddToChannel], [false, true])
  assert.equal(asColleague.decisions.sides.find(({ side }) => side === 'client')?.reads, false)

  await joinChannel(db, channel, customer.userId)
  const asClient = await readThread(await sessionOf(customer, path), task.id)
  assert.deepEqual([asClient.decisions.canManageAccess, asClient.decisions.canAddToChannel, asClient.decisions.sides], [false, false, []])
})

test('Board filters tasks by channel, state, assignment and field labels together', async () => {
  const { taskList } = await import('./queries.ts')
  const { planTasks } = await import('./web.ts')
  const session = await sessionOf(manager)
  const channel = session.access.named('cantiere')
  const steps = [{ ...step('urgent', 'Prova'), priority: 'urgent', assignee: 'teo' }, step('low', 'Prova')]
  await planTasks({ channel: 'cantiere', clientId: 'filter-check', steps }, session)
  const query = { channel, state: 'ready', project: 'Prova', priority: 'urgent', person: 'teo' }
  const found = await taskList(session, query)
  assert.deepEqual(
    found.items.map((t) => t.text),
    ['Compito urgent']
  )
  const other = await taskList(session, { ...query, person: 'dora' })
  const blocked = await taskList(session, { ...query, state: 'blocked' })
  assert.deepEqual(other.items, [])
  assert.deepEqual(blocked.items, [])
})
