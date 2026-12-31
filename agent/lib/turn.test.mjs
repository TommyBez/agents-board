import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { openDispatches } from '../../lib/dev-agent/records.ts'
import { INTERNAL } from '../../lib/spaces/identity.ts'
import { setLevel } from '../../lib/spaces/internal-agents.ts'
import { devTurns } from '../../lib/testing/dev-turns.mjs'
import { createMember, testWorkspace } from '../../lib/testing/workspace.mjs'

const { db, team } = await testWorkspace({ channels: ['product'] })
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
  const { id, turn } = await giveTask('product', 'Write the notes')
  await finishTurn(authorizedTurn(turn.auth), 'paused')
  const { task, labels, replies } = await threadOf(id)
  const text = 'I stopped without closing the task: reply here and I’ll continue.'
  assert.equal(task.state, 'blocked')
  assert.deepEqual(task.blocked, { kind: 'needs_input', reason: text })
  assert.equal(labels.answerer, 'admin')
  assert.deepEqual(replies, [`@admin ${text}`])
  assert.equal(await isMentioned('admin', id), true)

  await write(id, 'Go on, then')
  const resumed = await nextTurn()
  assert.equal(resumed.text, 'Go on, then')
  assert.equal(resumed.auth.attributes.claimEpoch, '2')
})

test('a question of Dev mentions who gave the work, and any person who may give work restarts it by replying, in a turn of their own', async () => {
  await setLevel(db, INTERNAL, 'dev', 'team')
  const { id, turn } = await giveTask('product', 'Prepare the price list')
  assert.deepEqual(await callTool('task_block', { question: 'Which prices?' }, turn), { ok: true })
  const { replies } = await threadOf(id)
  assert.deepEqual(replies, ['@admin Which prices?'])
  await write(id, 'The January ones', luca)
  const resumed = await nextTurn()
  assert.equal(resumed.text, 'The January ones')
  assert.equal(resumed.auth.principalId, turn.auth.principalId.replace(/admin$/u, 'luca'))
  assert.equal(resumed.auth.attributes.userId, luca.userId)
  assert.match(resumed.context.join(' '), /@luca/u)
  assert.deepEqual(await callTool('task_block', { question: 'With or without VAT?' }, resumed), { ok: true })
  const { labels, replies: later } = await threadOf(id)
  assert.equal(labels.answerer, 'luca')
  assert.equal(later.at(-1), '@luca With or without VAT?')
  await setLevel(db, INTERNAL, 'dev', 'administrator')
})

test('a reply of someone who cannot give work leaves the task stopped and says who must answer', async () => {
  const { id, turn } = await giveTask('product', 'Choose the cover')
  await callTool('task_block', { question: 'Which color?' }, turn)
  await write(id, 'Blue', luca)
  assert.deepEqual(await openDispatches(db, { limit: 10 }), [])
  const { task, labels, replies } = await threadOf(id)
  assert.equal(task.state, 'blocked')
  assert.equal(labels.answerer, 'admin')
  assert.deepEqual(replies, ['@admin Which color?', 'Blue'])
})

test('a cancelled turn gives its task back without a word', async () => {
  const { id, turn } = await giveTask('product', 'Reorder the notes')
  await finishTurn(authorizedTurn(turn.auth), 'cancelled')
  const { task, replies } = await threadOf(id)
  assert.equal(task.state, 'ready')
  assert.deepEqual(replies, [])
})

test('the question of Dev is posted once, and the end of its turn adds nothing', async () => {
  const { id, turn } = await giveTask('product', 'Choose the title')
  assert.deepEqual(await callTool('task_block', { question: 'Which of the two?' }, turn), { ok: true })
  const again = await callTool('task_block', { question: 'Which of the two?' }, turn)
  assert.equal(again.ok, false)
  await finishTurn(authorizedTurn(turn.auth), 'completed')
  const { task, replies } = await threadOf(id)
  assert.equal(task.blocked.reason, 'Which of the two?')
  assert.deepEqual(replies, ['@admin Which of the two?'])
})

test('a turn without a task asks nothing when it ends', async () => {
  const { id } = await team.as('admin').post('product', 'How is it going?')
  await write(id, '@dev what is missing?')
  const { auth } = await nextTurn()
  await finishTurn(authorizedTurn(auth), 'completed')
  const { labels, replies } = await threadOf(id)
  assert.deepEqual([labels, replies], [{}, ['@dev what is missing?']])
})
