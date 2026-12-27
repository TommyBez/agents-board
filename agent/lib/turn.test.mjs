import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { devTurns } from '../../lib/testing/dev-turns.mjs'
import { createMember, testWorkspace } from '../../lib/testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true, channels: ['prodotto'] })
const admin = { userId: await createMember(db, 'admin', { manager: true }), handle: 'admin', isAdmin: true, internal: true }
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

test('a paused turn asks a free question that mentions the administrator', async () => {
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
