import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AGENT_LEVELS } from '../agents.ts'
import { actingAs } from '../testing/actions.mjs'
import { addColleague, createPilot } from '../testing/spaces.mjs'
import { createMember, joinSpace, testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './identity.ts'
import { setLevel } from './internal-agents.ts'

const { db, team } = await testWorkspace()
const { openSession, reachSession, PREVIEW_COOKIE } = await import('./session.ts')

test('a closed space, or one the person is not in, opens for nobody', async () => {
  const { createSpace, changeStatus } = await import('./manage.ts')
  const { studio, customer, path } = await createPilot(db)
  const stranger = { userId: await createMember(db, 'bruno'), handle: 'bruno', isAdmin: false }
  const session = await openSession(customer, path)
  assert.equal(session.member, customer)
  assert.equal(session.space.path, path)
  assert.deepEqual([...session.access.allowed], [path])
  assert.equal(await openSession(stranger, path), null)
  assert.equal(await openSession(customer, INTERNAL), null)
  assert.equal(await openSession(studio, 's-000000000000000000000000'), null)
  const draft = await createSpace(studio, 'Cobalt', 'Drafts')
  assert.equal(await openSession(studio, draft), null)
  await changeStatus(studio.userId, path, 'paused')
  assert.equal(await openSession(studio, path), null)
  assert.equal(await openSession(customer, path), null)
})

test('the manager of a closed space reaches Access, nobody reads it', async () => {
  const { changeStatus } = await import('./manage.ts')
  const { channelDirectory } = await import('../channels/directory.ts')
  const { unreadSummary } = await import('../inbox/board.ts')
  const { studio, customer, path } = await createPilot(db, 'Doric', 'dora', 'dino')
  await changeStatus(studio.userId, path, 'paused')
  const session = await reachSession(studio, path)
  assert.equal(session.space.manager, true)
  assert.equal(session.space.status, 'paused')
  assert.deepEqual([...session.access.allowed], [])
  const { channels } = await channelDirectory(session)
  assert.deepEqual(channels, [])
  const { count } = await unreadSummary(session)
  assert.equal(count, 0)
  assert.equal(await reachSession(customer, path), null)
})

test('the same channel name in two spaces gives two channels', async () => {
  const { openChannel } = await import('../channels/manage.ts')
  const aurora = await createPilot(db, 'Aurora', 'ada', 'anna')
  const borealis = await createPilot(db, 'Borealis', 'bea', 'berto')
  await joinSpace(db, aurora.studio.userId, borealis.space.id, 'team')
  await openChannel(aurora.space, 'copy', { userId: aurora.studio.userId, isPrivate: false })
  await openChannel(borealis.space, 'copy', { userId: aurora.studio.userId, isPrivate: false })
  const [first, second] = await Promise.all([openSession(aurora.studio, aurora.path), openSession(aurora.studio, borealis.path)])
  const [here, there] = [first.access.named('copy'), second.access.named('copy')]
  assert.notEqual(here.path, there.path)
  assert.equal(first.access.canRead(there.path), false)
  assert.equal(second.access.canRead(here.path), false)
})

const previewOf = (path) => `${PREVIEW_COOKIE}=${path}`
const viewAs = async (t, person, path, cookies) => {
  const { viewSession } = await import('./session.ts')
  return await actingAs(t, person.userId, async () => await viewSession(person, path), cookies)
}

const channelsOf = ({ channels }) => channels.map(({ name }) => name)

test('a preview sees only public channels, and only the manager of that client space can open it', async (t) => {
  const { openChannel } = await import('../channels/manage.ts')
  const { unreadSummary } = await import('../inbox/board.ts')
  const { studio, customer, space, path } = await createPilot(db, 'Elba', 'ettore', 'emma')
  const colleague = await addColleague(db, space, 'enzo')
  const other = await createPilot(db, 'Lighthouse', 'fausto', 'franca')
  await openChannel(space, 'margins', { userId: studio.userId, isPrivate: true })

  const preview = await viewAs(t, studio, path, previewOf(path))
  assert.equal(preview.preview, true)
  assert.deepEqual(channelsOf(preview.access), ['general'])
  assert.deepEqual(channelsOf(await preview.access.recheck()), ['general'])
  const { count } = await unreadSummary(preview)
  assert.equal(count, 0)

  const views = await Array.fromAsync(
    [
      [studio, path, ''],
      [studio, path, previewOf(other.path)],
      [customer, path, previewOf(path)],
      [colleague, path, previewOf(path)],
      [{ userId: await createMember(db, 'manager', { manager: true }), handle: 'manager' }, INTERNAL, previewOf(INTERNAL)],
    ],
    async ([person, slug, cookies]) => await viewAs(t, person, slug, cookies)
  )
  assert.deepEqual(
    views.map((view) => view.preview),
    views.map(() => false)
  )
  assert.deepEqual(channelsOf(views[0].access), ['general', 'margins'])
  assert.equal(await viewAs(t, colleague, other.path, previewOf(other.path)), null)
})

test('a preview has the internal agents that the client may give work to', async (t) => {
  const { studio, space, path } = await createPilot(db, 'Rainbow', 'ivano', 'ilda')
  const agents = await Array.fromAsync(AGENT_LEVELS, async (level) => {
    await setLevel(db, space.id, 'dev', level)
    const [preview, real] = [await viewAs(t, studio, path, previewOf(path)), await viewAs(t, studio, path, '')]
    return [level, [...preview.agents], [...real.agents]]
  })
  assert.deepEqual(agents, [
    ['disabled', [], []],
    ['administrator', [], []],
    ['team', [], ['dev']],
    ['everyone', ['dev'], ['dev']],
  ])
})

test('an action during a preview uses the real session', async (t) => {
  const { openChannel } = await import('../channels/manage.ts')
  const { sendMessage } = await import('../messages/actions.ts')
  const { studio, space, path } = await createPilot(db, 'Gorge', 'gigi', 'greta')
  await openChannel(space, 'margins', { userId: studio.userId, isPrivate: true })
  const message = { space: path, channel: 'margins', text: 'Margin to review', clientId: crypto.randomUUID(), files: [], noSync: true }
  const sent = await actingAs(t, studio.userId, async () => await sendMessage(message), previewOf(path))
  assert.equal(sent.ok, true, sent.error)
  const { access } = await openSession(studio, path)
  const { threads } = await team.threads({ channel: access.named('margins').path })
  assert.deepEqual(
    threads.map(({ message: { text } }) => text),
    [message.text]
  )
})
