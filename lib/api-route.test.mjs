import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from './spaces/identity.ts'
import { actingAs } from './testing/actions.mjs'
import { createPilot } from './testing/spaces.mjs'
import { createMember, joinChannel, leaveChannel, makePrivate, registerChannel, sessionOf, testWorkspace } from './testing/workspace.mjs'

const { db, team } = await testWorkspace()
const { GET: matches } = await import('../app/api/spaces/[space]/tasks/matches/route.ts')
const { GET: tasks } = await import('../app/api/spaces/[space]/tasks/route.ts')
const { GET: search } = await import('../app/api/spaces/[space]/search/route.ts')
const { GET: inboxRoute } = await import('../app/api/spaces/[space]/inbox/route.ts')
const { GET: activity } = await import('../app/api/spaces/[space]/activity/route.ts')
const { POST: typing } = await import('../app/api/spaces/[space]/channels/[channel]/typing/route.ts')
const { GET: download } = await import('../app/api/files/route.ts')
const { TYPING_THREAD_HEADER } = await import('./messages/typing.ts')

const found = async (response) => {
  const { items } = await response.json()
  return items.map(({ id, channel }) => ({ id, channel }))
}

const routesFor = (t, userId, cookies = '') => {
  const get = async (route, params, query) => {
    const request = new Request(`http://localhost/?${new URLSearchParams(query)}`)
    return await actingAs(t, userId, async () => await route(request, { params: Promise.resolve(params) }), cookies)
  }
  return {
    matches: async (space, query) => await get(matches, { space }, query),
    tasks: async (space, channel) => await get(tasks, { space }, { channel }),
    search: async (space, query) => await get(search, { space }, { q: 'albatross', ...query }),
    inbox: async (space, query = {}) => await get(inboxRoute, { space }, query),
    activity: async (space, query = {}) => await get(activity, { space }, query),
    file: async ({ id, attachments }) => await get(download, {}, { message: id, file: attachments[0].id }),
    typing: async (space, channel, thread) => {
      const request = new Request('http://localhost/', { method: 'POST', headers: { [TYPING_THREAD_HEADER]: thread } })
      return await actingAs(t, userId, async () => await typing(request, { params: Promise.resolve({ space, channel }) }))
    },
  }
}

const statuses = async (requests) => {
  const answers = await Promise.all(requests)
  return answers.map(({ status }) => status)
}

test('a route finds a channel by its name, and one the person cannot read is the same as missing', async (t) => {
  const path = 'general/0a1b2c3d'
  const hidden = 'general/1a2b3c4d'
  const lia = routesFor(t, await createMember(db, 'lia'))
  await registerChannel(db, { path, name: 'copy' })
  await registerChannel(db, { path: hidden, name: 'confidential' })
  await makePrivate(db, hidden, await createMember(db, 'olga'))
  const { task } = await team.as('olga').tasks.create(path, 'Albatross to review')
  await team.as('olga').tasks.create(hidden, 'Albatross confidential')

  assert.deepEqual(await found(await lia.tasks(INTERNAL, 'copy')), [{ id: task.id, channel: 'copy' }])
  assert.deepEqual(await found(await lia.search(INTERNAL, { channel: 'copy' })), [{ id: task.id, channel: 'copy' }])
  const [ready, done, privateTasks] = await Promise.all([
    lia.matches(INTERNAL, { state: 'ready', channel: 'copy' }),
    lia.matches(INTERNAL, { state: 'done' }),
    lia.matches(INTERNAL, { channel: 'confidential' }),
  ])
  assert.deepEqual(await ready.json(), [task.id])
  assert.deepEqual(await done.json(), [])
  assert.equal(privateTasks.status, 404)
  const typed = await lia.typing(INTERNAL, 'copy', task.id)
  assert.equal(typed.status, 204)
  await Promise.all(
    ['confidential', 'elsewhere', path].map(async (channel) => {
      const requests = [lia.tasks(INTERNAL, channel), lia.search(INTERNAL, { channel }), lia.typing(INTERNAL, channel, task.id)]
      assert.deepEqual(await statuses(requests), [404, 404, 404], channel)
    })
  )
})

test('another space’s channel, thread and file are missing, not forbidden', async (t) => {
  const { openChannel } = await import('./channels/manage.ts')
  const { postMessage } = await import('./messages/send.ts')
  const aurora = await createPilot(db)
  const borealis = await createPilot(db, 'Borealis', 'marta', 'bruno')
  await openChannel(borealis.space, 'copy', { userId: borealis.studio.userId, isPrivate: false })
  const files = [new File(['Confidential draft'], 'draft.txt')]
  const secret = await postMessage(
    await sessionOf(borealis.studio, borealis.path),
    { channel: 'copy' },
    { id: crypto.randomUUID(), text: 'Albatross of Borealis', files }
  )
  const { message } = await team.thread(secret.id)
  const giulia = routesFor(t, aurora.customer.userId)
  const bruno = routesFor(t, borealis.customer.userId)

  assert.deepEqual(await found(await giulia.search(aurora.path, {})), [])
  assert.deepEqual(await found(await bruno.search(borealis.path, {})), [{ id: secret.id, channel: 'copy' }])
  const downloaded = await bruno.file(message)
  assert.equal(await downloaded.text(), 'Confidential draft')
  assert.deepEqual(
    await statuses([
      giulia.tasks(aurora.path, 'copy'),
      giulia.search(aurora.path, { channel: 'copy' }),
      giulia.typing(aurora.path, 'copy', secret.id),
      giulia.typing(aurora.path, 'general', secret.id),
      giulia.tasks(borealis.path, 'copy'),
      giulia.search(borealis.path, {}),
      giulia.typing(borealis.path, 'copy', secret.id),
      giulia.activity(borealis.path),
      giulia.activity(INTERNAL),
      giulia.file(message),
    ]),
    Array.from({ length: 10 }, () => 404)
  )
})

test('a file is not delivered to whoever loses its channel while Board was answering', async (t) => {
  const { postMessage } = await import('./messages/send.ts')
  const path = 'general/2a3b4c5d'
  const [owner, reader] = [await createMember(db, 'pietro'), await createMember(db, 'rosa')]
  await registerChannel(db, { path, name: 'contracts' })
  await makePrivate(db, path, owner)
  await joinChannel(db, path, owner)
  await joinChannel(db, path, reader)
  const files = [new File(['Contract draft'], 'contract.txt')]
  const input = { id: crypto.randomUUID(), text: 'Here is the draft', files }
  const { id } = await postMessage(await sessionOf({ userId: owner, handle: 'pietro' }), { channel: 'contracts' }, input)
  const { message } = await team.thread(id)
  const rosa = routesFor(t, reader)
  const before = await rosa.file(message)
  assert.equal(await before.text(), 'Contract draft')

  const as = team.as.bind(team)
  t.mock.method(team, 'as', (...identity) => {
    const board = as(...identity)
    return {
      ...board,
      async download(file) {
        const response = await board.download(file)
        await leaveChannel(db, path, reader)
        return response
      },
    }
  })
  const after = await rosa.file(message)
  assert.equal(after.status, 404)
  assert.equal(await after.text(), '')
})

test('the inbox route paginates within the space and blocks invalid views, cursors and previews', async (t) => {
  const { studio, customer, path } = await createPilot(db, 'Stella', 'sara', 'simone')
  await team.as(studio.handle).inbox.follow({ channel: path })
  await team.as(studio.handle).inbox.follow({ channel: 'general' })
  const messages = await Array.fromAsync(
    { length: 42 },
    async (_, i) => await team.as(customer.handle).post(path, { text: `Update ${i}`, noSync: true })
  )
  await team.as('piero').post('general', { text: 'Internal', noSync: true })

  const sara = routesFor(t, studio.userId)
  const firstResponse = await sara.inbox(path, { view: 'all' })
  assert.equal(firstResponse.status, 200)
  const first = await firstResponse.json()
  assert.equal(first.items.length, 40)
  assert.ok(first.next)

  const secondResponse = await sara.inbox(path, { view: 'all', after: first.next })
  assert.equal(secondResponse.status, 200)
  const second = await secondResponse.json()
  assert.equal(second.items.length, 2)
  assert.equal(second.next, null)
  assert.deepEqual(
    [...first.items, ...second.items].map(({ thread }) => thread),
    messages.toReversed().map(({ id }) => id)
  )

  assert.ok(first.feed)
  await team.as(studio.handle).inbox.mark(second.items[0].thread)
  const updates = await sara.activity(path, { feed: 'inbox', after: first.feed })
  const changes = await updates.json()
  assert.equal(changes.changed, true)
  const updated = await sara.inbox(path, { after: first.next })
  const reread = await updated.json()
  assert.ok(reread.items[0].version > second.items[0].version)
  assert.equal(reread.items[0].unread, 0)
  const previewSara = routesFor(t, studio.userId, `preview=${path}`)
  const previewFeed = await previewSara.activity(path, { feed: 'inbox' })
  assert.equal(previewFeed.status, 404)
  const outsider = routesFor(t, customer.userId)
  const checks = [
    await sara.inbox(path, { view: 'invalid' }),
    await sara.inbox(path, { view: 'all', after: 'stale' }),
    await previewSara.inbox(path, { view: 'all' }),
    await outsider.inbox(INTERNAL, { view: 'all' }),
  ]
  assert.deepEqual(
    checks.map(({ status }) => status),
    [400, 400, 404, 404]
  )
})
