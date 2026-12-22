import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mayManageTask, taskAssignee, taskCapabilities } from './policy.ts'
import { currentTask } from './state.ts'

test('only administrators manage a reserved or label-only Dev assignment, even during a label change', () => {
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

test("only a failed task or a ready Dev task gets a retry, and Dev only on the administrator's own instructions", () => {
  const admin = { profile: 'ada', person: { userId: 'u1', handle: 'ada', isAdmin: true } }
  const can = (state, assignee, author = 'ada') =>
    taskCapabilities(
      {
        by: { principal: 'project:one', profile: author },
        task: { state, owner: 'project:one', by: `project:one+${author}`, for: null, claim: null },
        labels: assignee ? { assegnato: assignee } : {},
      },
      admin,
      new Map(),
      'project:one'
    )
  const retry = (...args) => {
    const { reopen, redispatch } = can(...args)
    return reopen || redispatch
  }
  assert.equal(retry('ready', 'dev'), true)
  assert.equal(can('ready', 'dev').reopen, false)
  assert.equal(retry('failed', 'dev'), true)
  assert.equal(retry('failed', 'dev', 'mara'), false)
  assert.equal(retry('ready', 'mara'), false)
  assert.equal(retry('failed', null), true)
  for (const state of ['waiting', 'blocked', 'claimed', 'canceled', 'completed']) {
    assert.equal(retry(state, 'dev'), false)
  }
})

test('the owner can reroute open work, only cancel claimed work and change nothing once it is finished', () => {
  const owner = { profile: 'ada', person: { userId: 'u1', handle: 'ada', isAdmin: false } }
  const allowed = (state) => {
    const claim = state === 'claimed' ? { until: new Date(Date.now() + 60_000).toISOString(), actor: 'project:one+mara' } : null
    const root = {
      by: { principal: 'project:one', profile: 'ada' },
      task: { state, owner: 'project:one', by: 'project:one+ada', for: null, claim },
      labels: {},
    }
    const { assign, needs, edit, cancel } = taskCapabilities(root, owner, new Map(), 'project:one')
    return { assign, needs, edit, cancel }
  }
  for (const state of ['waiting', 'ready', 'blocked']) {
    assert.deepEqual(allowed(state), { assign: true, needs: true, edit: true, cancel: true }, state)
  }
  assert.deepEqual(allowed('claimed'), { assign: false, needs: false, edit: true, cancel: true })
  for (const state of ['completed', 'failed', 'canceled']) {
    assert.deepEqual(allowed(state), { assign: false, needs: false, edit: false, cancel: false }, state)
  }
})

test('an expired claim stops conferring ownership at the deadline and retains the native reservation', () => {
  const root = {
    labels: { 'board.task': 'claimed', assegnato: 'old', project: 'Revisione' },
    task: { owner: 'team', for: 'team+ines', state: 'claimed', epoch: 5, claim: { until: '2026-09-10T18:00:00Z' } },
  }
  const deadline = Date.parse(root.task.claim.until)
  assert.equal(currentTask(root, deadline - 1), root)
  const expired = currentTask(root, deadline)
  assert.equal(expired.task.state, 'ready')
  assert.equal(expired.task.claim, null)
  assert.equal(expired.task.epoch, 5)
  assert.equal(expired.labels['board.task'], 'ready')
  assert.equal(taskAssignee(expired), 'ines')
  assert.equal(root.task.state, 'claimed')
  assert.equal(root.labels['board.task'], 'claimed')
  assert.equal(currentTask(expired, deadline + 1), expired)
})

test('a task that Dev created belongs to the administrator, but not to the agents of the administrator', () => {
  const root = {
    by: { principal: 'project:one', profile: 'dev' },
    task: { state: 'ready', owner: 'project:one', by: 'project:one+dev', for: 'project:one+mara', claim: null },
    labels: {},
  }
  const owns = (viewer) => taskCapabilities(root, viewer, new Map(), 'project:one').owner
  const ada = { userId: 'u1', handle: 'ada', isAdmin: true }
  assert.equal(owns({ profile: 'ada', person: ada }), true)
  assert.equal(owns({ profile: 'ada--codex', person: ada }), false)
  assert.equal(owns({ profile: 'mara', person: { userId: 'u2', handle: 'mara', isAdmin: false } }), false)
})
