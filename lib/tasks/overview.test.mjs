import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fieldLabels, taskFields, validFields, DEFAULT_FIELDS, withoutStep } from './fields.ts'
import { compareTasks, laneFor, mine, needsDecision, overdue, projectsOf, progressOf } from './overview.ts'
import { currentTask, taskAssignee } from './policy.ts'

function task(fields) {
  return {
    ...DEFAULT_FIELDS,
    state: 'ready',
    viewerCanDecide: false,
    viewerIsCreator: false,
    createdAt: '2026-03-05',
    creator: { handle: 'ines' },
    ...fields,
  }
}

test('planning fields share the same Board labels and validate calendar dates', () => {
  const values = { project: 'Versione 2', priority: 'high', due: '2028-02-29' }
  assert.equal(validFields(values), true)
  assert.deepEqual(taskFields({ ...fieldLabels(values), other: 'unrelated' }), values)
  assert.deepEqual(fieldLabels(DEFAULT_FIELDS), {})
  assert.deepEqual(taskFields({ priority: 'typo', due: '2027-02-29' }), DEFAULT_FIELDS)
  for (const due of ['2026-04-31', '2026-10-00', '2026-01-05Z', '24-06-07']) {
    assert.equal(validFields({ ...values, due }), false)
  }
  assert.equal(validFields({ ...values, project: 'one|two' }), false)
})

test('delegated tasks are personal and decisions stay ahead of urgent work and closed tasks', () => {
  const urgent = task({ priority: 'urgent' })
  const failed = task({ state: 'failed', viewerCanDecide: true })
  const done = task({ state: 'completed', priority: 'urgent' })
  const delegated = task({ assignee: { handle: 'nova--ines', via: 'ines' }, due: '2026-03-09' })
  assert.equal(needsDecision(failed), true)
  assert.equal(laneFor(failed.state).id, 'hold')
  assert.equal(mine(delegated, 'ines'), true)
  assert.equal(mine(delegated, 'nova--ines'), true)
  assert.equal(mine(delegated, 'oliver'), false)
  assert.equal(overdue(delegated, '2026-03-09'), false)
  assert.equal(overdue(delegated, '2026-03-10'), true)
  assert.equal(overdue({ ...delegated, state: 'completed' }, '2026-03-10'), false)
  assert.deepEqual([urgent, done, failed, delegated].sort(compareTasks), [failed, urgent, delegated, done])
})

test('progress excludes cancellations, counts failures as unresolved and prioritizes blocked projects', () => {
  const tasks = ['completed', 'failed', 'canceled', 'ready'].map((state) => task({ state, project: 'Zeta' }))
  assert.deepEqual(progressOf(tasks), { done: 1, total: 3, blocked: 1, progress: 33 })
  assert.deepEqual(progressOf([{ state: 'canceled' }]), { done: 0, total: 0, blocked: 0, progress: 0 })
  const projects = projectsOf([task({ project: 'A' }), ...tasks, task({})])
  assert.deepEqual(
    projects.map((project) => project.name),
    ['Zeta', 'A'],
  )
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

test('removing a plan step preserves its predecessors and keeps parallel work independent', () => {
  const draft = [
    { key: 's1', needs: ['18'] },
    { key: 's2', needs: ['s1', '29'] },
    { key: 's3', needs: ['s2', 's1'] },
    { key: 's4', needs: [] },
  ]
  const next = withoutStep(draft, draft[1])
  assert.deepEqual(next, [draft[0], { key: 's3', needs: ['s1', '29'] }, draft[3]])
  assert.deepEqual(draft[2].needs, ['s2', 's1'])
})
