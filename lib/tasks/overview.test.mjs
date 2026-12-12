import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_FIELDS } from './labels.ts'
import { withoutStep } from '../../components/bacheca/drafts.ts'
import { compareTasks, mine, needsDecision, overdue, projectsOf, progressOf } from './overview.ts'

function task(fields) {
  return {
    ...DEFAULT_FIELDS,
    state: 'ready',
    can: { owner: false },
    createdAt: '2026-03-05',
    creator: { handle: 'ines' },
    ...fields,
  }
}

test('delegated tasks are personal and decisions stay ahead of urgent work and closed tasks', () => {
  const urgent = task({ priority: 'urgent' })
  const failed = task({ state: 'failed', can: { owner: true } })
  const done = task({ state: 'completed', priority: 'urgent' })
  const delegated = task({ assignee: { handle: 'nova--ines', via: 'ines' }, due: '2026-03-09' })
  assert.equal(needsDecision(failed), true)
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
