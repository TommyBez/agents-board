import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actingAs } from './testing/actions.mjs'
import { createMember, makePrivate, registerChannel, testWorkspace } from './testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })

const found = async (response) => {
  const { items } = await response.json()
  return items.map(({ id, channel }) => ({ id, channel }))
}

test('a route finds a channel by its name, and one the person cannot read is the same as missing', async (t) => {
  const { GET: tasks } = await import('../app/api/tasks/route.ts')
  const { GET: search } = await import('../app/api/search/route.ts')
  const { POST: typing } = await import('../app/api/channels/[channel]/typing/route.ts')
  const { TYPING_THREAD_HEADER } = await import('./messages/typing.ts')
  const path = 'generale/0a1b2c3d'
  const hidden = 'generale/1a2b3c4d'
  const reader = await createMember(db, 'lia')
  await registerChannel(db, { path, name: 'testi' })
  await registerChannel(db, { path: hidden, name: 'riservato' })
  await makePrivate(db, hidden, await createMember(db, 'olga'))
  const { task } = await team.as('olga').tasks.create(path, 'Albatros da rivedere')
  await team.as('olga').tasks.create(hidden, 'Albatros riservato')

  const get = async (route, query) => {
    const request = new Request(`http://localhost/?${new URLSearchParams(query)}`)
    return await actingAs(t, reader, async () => await route(request, { params: Promise.resolve({}) }))
  }
  const write = async (channel) => {
    const request = new Request('http://localhost/', { method: 'POST', headers: { [TYPING_THREAD_HEADER]: task.id } })
    return await actingAs(t, reader, async () => await typing(request, { params: Promise.resolve({ channel }) }))
  }
  assert.deepEqual(await found(await get(tasks, { channel: 'testi' })), [{ id: task.id, channel: 'testi' }])
  assert.deepEqual(await found(await get(search, { q: 'albatros', channel: 'testi' })), [{ id: task.id, channel: 'testi' }])
  const typed = await write('testi')
  assert.equal(typed.status, 204)
  await Promise.all(
    ['riservato', 'altrove', path].map(async (channel) => {
      const answers = await Promise.all([get(tasks, { channel }), get(search, { q: 'albatros', channel }), write(channel)])
      assert.deepEqual(
        answers.map(({ status }) => status),
        [404, 404, 404],
        channel
      )
    })
  )
})
