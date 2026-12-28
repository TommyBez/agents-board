import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { openDispatches } from '../../lib/dev-agent/records.ts'
import { INTERNAL } from '../../lib/spaces/identity.ts'
import { setLevel } from '../../lib/spaces/internal-agents.ts'
import { devTurns } from '../../lib/testing/dev-turns.mjs'
import { createMember, testWorkspace } from '../../lib/testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true, channels: ['prodotto'] })
const admin = { userId: await createMember(db, 'admin', { manager: true }), handle: 'admin', isAdmin: true }
const luca = { userId: await createMember(db, 'luca'), handle: 'luca', isAdmin: false }
const { callTool, giveTask, nextTurn, write } = await devTurns(db, admin)
const { authorizedTurn } = await import('./session.ts')
const { finishTurn } = await import('./turn.ts')
const { database } = await import('./db.ts')
after(async () => {
  const agentDatabase = await database()
  await agentDatabase.$client.end()
})

const threadOf = async (id) => {
  const { message, replies } = await team.thread(id)
  return { ...message, replies: replies.map(({ text }) => text.replaceAll(/@\[[^\]]*\+(?<handle>[^\]]+)\]/gu, '@$<handle>')) }
}
const isMentioned = async (handle, id) => {
  const { items } = await team.as(handle).inbox.items({ unread: true })
  return items.some(({ thread, reasons }) => thread === id && reasons.includes('mention'))
}

test('a paused turn asks a free question that mentions who gave the work', async () => {
  const { id, turn } = await giveTask('prodotto', 'Scrivi le note')
  await finishTurn(authorizedTurn(turn.auth), 'paused')
  const { task, labels, replies } = await threadOf(id)
  const text = 'Mi sono fermato senza chiudere il task: rispondi qui per farmi continuare.'
  assert.equal(task.state, 'blocked')
  assert.deepEqual(task.blocked, { kind: 'needs_input', reason: text })
  assert.equal(labels.attende, 'admin')
  assert.deepEqual(replies, [`@admin ${text}`])
  assert.equal(await isMentioned('admin', id), true)

  await write(id, 'Continua pure')
  const resumed = await nextTurn()
  assert.equal(resumed.text, 'Continua pure')
  assert.equal(resumed.auth.attributes.claimEpoch, '2')
})

test('a question of Dev mentions who gave the work, and any person who may give work restarts it by replying, in a turn of their own', async () => {
  await setLevel(db, INTERNAL, 'dev', 'team')
  const { id, turn } = await giveTask('prodotto', 'Prepara il listino')
  assert.deepEqual(await callTool('task_block', { question: 'Con quali prezzi?' }, turn), { ok: true })
  const { replies } = await threadOf(id)
  assert.deepEqual(replies, ['@admin Con quali prezzi?'])
  await write(id, 'Con quelli di gennaio', luca)
  const resumed = await nextTurn()
  assert.equal(resumed.text, 'Con quelli di gennaio')
  assert.equal(resumed.auth.principalId, turn.auth.principalId.replace(/admin$/u, 'luca'))
  assert.equal(resumed.auth.attributes.userId, luca.userId)
  assert.match(resumed.context.join(' '), /@luca/u)
  assert.deepEqual(await callTool('task_block', { question: 'Con o senza IVA?' }, resumed), { ok: true })
  const { labels, replies: later } = await threadOf(id)
  assert.equal(labels.attende, 'luca')
  assert.equal(later.at(-1), '@luca Con o senza IVA?')
  await setLevel(db, INTERNAL, 'dev', 'administrator')
})

test('a reply of someone who cannot give work leaves the task stopped and says who must answer', async () => {
  const { id, turn } = await giveTask('prodotto', 'Scegli la copertina')
  await callTool('task_block', { question: 'Quale colore?' }, turn)
  await write(id, 'Blu', luca)
  assert.deepEqual(await openDispatches(db, { limit: 10 }), [])
  const { task, labels, replies } = await threadOf(id)
  assert.equal(task.state, 'blocked')
  assert.equal(labels.attende, 'admin')
  assert.deepEqual(replies, ['@admin Quale colore?', 'Blu'])
})

test('a cancelled turn gives its task back without a word', async () => {
  const { id, turn } = await giveTask('prodotto', 'Riordina le note')
  await finishTurn(authorizedTurn(turn.auth), 'cancelled')
  const { task, replies } = await threadOf(id)
  assert.equal(task.state, 'ready')
  assert.deepEqual(replies, [])
})

test('the question of Dev is posted once, and the end of its turn adds nothing', async () => {
  const { id, turn } = await giveTask('prodotto', 'Scegli il titolo')
  assert.deepEqual(await callTool('task_block', { question: 'Quale dei due?' }, turn), { ok: true })
  const again = await callTool('task_block', { question: 'Quale dei due?' }, turn)
  assert.equal(again.ok, false)
  await finishTurn(authorizedTurn(turn.auth), 'completed')
  const { task, replies } = await threadOf(id)
  assert.equal(task.blocked.reason, 'Quale dei due?')
  assert.deepEqual(replies, ['@admin Quale dei due?'])
})

test('a turn without a task asks nothing when it ends', async () => {
  const { id } = await team.as('admin').post('prodotto', 'Come va?')
  await write(id, '@dev che cosa manca?')
  const { auth } = await nextTurn()
  await finishTurn(authorizedTurn(auth), 'completed')
  const { labels, replies } = await threadOf(id)
  assert.deepEqual([labels, replies], [{}, ['@dev che cosa manca?']])
})
