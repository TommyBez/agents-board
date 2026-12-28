import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { BoardError } from '@vercel/board'

import { connectIn, createPilot } from '../testing/spaces.mjs'
import { createMember, registerChannel, sessionOf, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })
const cantiere = 'generale/0a1b2c3d'
const archivio = 'generale/1a2b3c4d'
await registerChannel(db, { path: cantiere, name: 'cantiere' })
await registerChannel(db, { path: archivio, name: 'archivio' })

const reader = async (handle) => await sessionOf({ userId: await createMember(db, handle), handle })

const thread = async (count) => {
  const root = await team.as('piero').post(cantiere, { text: 'Avvio', noSync: true })
  const replies = await Array.fromAsync(
    { length: count },
    async (_, i) => await team.as('piero').reply(root.id, { text: `Risposta ${i}`, noSync: true })
  )
  return { root, replies }
}

const texts = (items) => items.map(({ text }) => text)
const found = ({ items }) => items.map(({ id, channel }) => ({ id, channel }))

test('a thread shows its newest replies and loads the whole thread when the target is earlier', async () => {
  const { readThread } = await import('./queries.ts')
  const session = await reader('vera')
  const { root, replies } = await thread(85)
  const latest = await readThread(session, root.id)
  assert.deepEqual(texts(latest.replies), texts(replies.slice(-80)))
  assert.equal(latest.root.id, root.id)
  assert.deepEqual(new Set([latest.root, ...latest.replies].map(({ channel }) => channel)), new Set(['cantiere']))
  assert.equal(latest.earlier, true)
  const near = await readThread(session, replies.at(-1).id)
  assert.equal(near.replies.length, 80)
  assert.equal(near.root.id, root.id)
  for (const whole of [
    await readThread(session, root.id, { all: true }),
    await readThread(session, replies[2].id),
    await readThread(session, root.id, { reveal: replies[3].id }),
  ]) {
    assert.deepEqual(texts(whole.replies), texts(replies))
    assert.equal(whole.earlier, false)
  }
  const short = await thread(3)
  const small = await readThread(session, short.root.id, { reveal: short.replies[0].id })
  assert.deepEqual(texts(small.replies), texts(short.replies))
  assert.equal(small.earlier, false)
})

test('a very long thread includes every page of replies', async () => {
  const { readThread } = await import('./queries.ts')
  const session = await reader('ugo')
  const { root, replies } = await thread(2001)
  const expanded = await readThread(session, root.id, { replies: 2 })
  assert.deepEqual(texts(expanded.replies), texts(replies.slice(-160)))
  assert.equal(expanded.earlier, true)
  const whole = await readThread(session, root.id, { all: true })
  assert.equal(whole.replies.length, 2001)
  assert.equal(whole.replies.at(-1).text, replies[2000].text)
})

test('a thread names authors with a profile and falls back to the handle for the others', async () => {
  const { readThread } = await import('./queries.ts')
  const session = await reader('lia')
  await createMember(db, 'nina')
  const root = await team.as('nina').post(cantiere, { text: 'Chi c’è?', noSync: true })
  await team.as('sconosciuto').reply(root.id, { text: 'Io', noSync: true })
  const read = await readThread(session, root.id)
  assert.deepEqual(read.root.author, { handle: 'nina', name: 'nina Test', kind: 'human', listed: true })
  assert.deepEqual(read.replies[0].author, { handle: 'sconosciuto', name: '@sconosciuto', kind: 'human', listed: false })
})

test('a channel feed reads as many pages of threads as asked and says when older ones remain', async () => {
  const { threadPage } = await import('./queries.ts')
  const session = await reader('teo')
  const posted = await Array.fromAsync(
    { length: 120 },
    async (_, i) => await team.as('piero').post(archivio, { text: `Nota ${i}`, noSync: true })
  )
  const newest = await threadPage(session, session.access.named('archivio'))
  assert.equal(newest.items.length, 50)
  assert.equal(newest.items[0].root.channel, 'archivio')
  assert.ok(newest.next)
  const deeper = await threadPage(session, session.access.named('archivio'), 2)
  assert.equal(deeper.items.length, 100)
  assert.ok(deeper.next)
  assert.equal(new Set(deeper.items.map(({ root }) => root.id)).size, 100)
  const whole = await threadPage(session, session.access.named('archivio'), 5)
  assert.equal(whole.items.length, 120)
  assert.equal(whole.next, null)
  assert.deepEqual(new Set(whole.items.map(({ root }) => root.id)), new Set(posted.map(({ id }) => id)))
})

test('a search answers with the names of the channels, in one of them or in all', async (t) => {
  const { searchMessages } = await import('./queries.ts')
  const session = await reader('nora')
  const first = await team.as('piero').post(archivio, { text: 'Albatros in archivio', noSync: true })
  const second = await team.as('piero').post(cantiere, { text: 'Albatros in cantiere', noSync: true })
  const text = 'albatros'
  assert.deepEqual(
    new Set(found(await searchMessages(session, { text }))),
    new Set([
      { id: first.id, channel: 'archivio' },
      { id: second.id, channel: 'cantiere' },
    ])
  )
  assert.deepEqual(found(await searchMessages(session, { text, channel: session.access.named('archivio') })), [
    { id: first.id, channel: 'archivio' },
  ])

  await Promise.all(
    Array.from({ length: 8 }, async (_, i) => {
      await registerChannel(db, { path: `generale/${i}a2b3c4e`, name: `banco-${i}` })
    })
  )
  const wide = await sessionOf(session.member)
  const as = team.as.bind(team)
  t.mock.method(team, 'as', (...input) => {
    const board = as(...input)
    return {
      ...board,
      async threads(query) {
        if (query.channel === undefined) {
          throw new BoardError('not_supported', 'Channel required', 501)
        }
        return await board.threads(query)
      },
    }
  })
  const start = await searchMessages(wide, { text })
  assert.deepEqual(found(start), [{ id: first.id, channel: 'archivio' }])
  const rest = await searchMessages(wide, { text, after: start.next })
  assert.deepEqual(found(rest), [{ id: second.id, channel: 'cantiere' }])
  assert.equal(rest.next, null)
})

test('a search in a client space names whoever wrote, and an agent with the person it acts for', async () => {
  const { searchMessages } = await import('./queries.ts')
  const { postMessage } = await import('./send.ts')
  const { space, customer, path } = await createPilot(db, 'Aurora', 'olga', 'anna')
  const session = await sessionOf(customer, path)
  const { call } = await connectIn(db, space, customer, 'penna')
  await call('post_message', { channel: 'generale', text: 'Gabbiano scritto da un agente' })
  await postMessage(session, { channel: 'generale' }, { id: randomUUID(), text: 'Gabbiano scritto da Anna', files: [] })
  const { items } = await searchMessages(session, { text: 'gabbiano' })
  assert.deepEqual(
    new Map(items.map(({ text, author }) => [text, author])),
    new Map([
      ['Gabbiano scritto da un agente', 'penna via @anna'],
      ['Gabbiano scritto da Anna', '@anna'],
    ])
  )
})

test('a fallback search auto-advances past empty channel pages and reports failed channels on partial results', async (t) => {
  const { searchMessages } = await import('./queries.ts')
  await Promise.all(
    Array.from({ length: 10 }, async (_, i) => {
      await registerChannel(db, { path: `generale/f${String(i).padStart(7, '0')}`, name: `aa-vuoto-${String(i).padStart(2, '0')}` })
    })
  )
  const ultimo = 'generale/f9999999'
  await registerChannel(db, { path: ultimo, name: 'zz-ultimo' })
  const match = await team.as('piero').post(ultimo, { text: 'Pellicano lontano', noSync: true })
  const session = await reader('clara')

  const as = team.as.bind(team)
  t.mock.method(team, 'as', (...input) => {
    const board = as(...input)
    return {
      ...board,
      async threads(query) {
        if (query.channel === undefined) {
          throw new BoardError('not_supported', 'Channel required', 501)
        }
        if (query.channel === 'generale/f0000000') {
          throw new BoardError('unavailable', 'Server offline', 503)
        }
        return await board.threads(query)
      },
    }
  })

  const page = await searchMessages(session, { text: 'pellicano' })
  assert.deepEqual(found(page), [{ id: match.id, channel: 'zz-ultimo' }])
  assert.equal(page.partial, true)
  assert.deepEqual(page.failedChannels, ['aa-vuoto-00'])
  assert.equal(page.next, null)
})
