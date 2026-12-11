import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mentionsDev } from './authority.ts'
import { canAssign, canRetry, isFinished, mayManageTask, taskAssignee } from '../tasks/policy.ts'

test('only administrators manage a native or legacy Dev assignment, even during a label change', () => {
  for (const root of [
    { task: { for: 'project:one+dev' }, labels: { assegnato: 'mara' } },
    { task: { for: null }, labels: { assegnato: 'dev' } },
  ]) {
    assert.equal(taskAssignee(root), 'dev')
    assert.equal(mayManageTask({ isAdmin: false }, root), false)
    assert.equal(mayManageTask({ isAdmin: true }, root), true)
  }
  const ordinary = { task: { for: 'project:one+devops' }, labels: { assegnato: 'mara' } }
  assert.equal(taskAssignee(ordinary), 'mara')
  assert.equal(mayManageTask({ isAdmin: false }, ordinary), true)
})

test('only a failed task or a ready Dev task gets a retry', () => {
  assert.equal(canRetry('ready', 'dev'), true)
  assert.equal(canRetry('ready', 'mara'), false)
  assert.equal(canRetry('failed', null), true)
  for (const state of ['waiting', 'blocked', 'claimed', 'canceled', 'completed']) assert.equal(canRetry(state, 'dev'), false)
})

test('a live claim prevents reassignment without closing the task', () => {
  assert.equal(canAssign('claimed'), false)
  assert.equal(isFinished('claimed'), false)
  for (const state of ['waiting', 'blocked', 'ready']) assert.equal(canAssign(state), true)
  for (const state of ['canceled', 'completed', 'failed']) {
    assert.equal(isFinished(state), true)
    assert.equal(canAssign(state), false)
  }
})

test('only a complete Dev mention in prose can open a thread', () => {
  for (const text of ['@dev guarda qui', 'ciao @Dev, puoi?', 'ok @[vercel:project:one+dev] grazie', '@dev.']) {
    assert.equal(mentionsDev(text), true, text)
  }
  for (const text of ['@developer', '@dev.ops', '@dev-ops', 'foo@dev', '@x/dev', '@dev/tools', '`@dev`', '```\n@dev\n```', 'dev', '@[p:x+devops]']) {
    assert.equal(mentionsDev(text), false, text)
  }
})
