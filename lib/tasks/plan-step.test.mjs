import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DEFAULT_FIELDS } from './labels.ts'
import {
  assignableHandles,
  incompatibleNeedsOf,
  planIncompatibilities,
  removeIncompatibleFromSteps,
  shouldSubmitOnEnter,
  stepProblem,
  withoutStep,
} from './plan-step.ts'

const step = (overrides = {}) => ({
  ...DEFAULT_FIELDS,
  key: 's1',
  text: 'Scrivere la nota',
  expected: '',
  assignee: null,
  needs: [],
  ...overrides,
})

const directory = {
  viewer: 'giulia',
  channels: [
    { name: 'generale', isPrivate: false, audience: 'Lo legge tutto il Team' },
    { name: 'riservato', isPrivate: true, audience: 'Privato · Giulia, Elisa' },
  ],
  everyone: {
    people: [
      { handle: 'giulia', name: 'Giulia', kind: 'human' },
      { handle: 'elisa', name: 'Elisa', kind: 'human' },
      { handle: 'pietro', name: 'Pietro', kind: 'human' },
    ],
    agents: [
      { handle: 'dev', name: 'Dev', kind: 'agent', canWrite: true },
      { handle: 'lettore', name: 'Lettore', kind: 'external-agent', canWrite: false },
    ],
  },
  private: {
    riservato: {
      people: [
        { handle: 'giulia', name: 'Giulia', kind: 'human' },
        { handle: 'elisa', name: 'Elisa', kind: 'human' },
      ],
      agents: [{ handle: 'dev', name: 'Dev', kind: 'agent', canWrite: true }],
    },
  },
}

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

test('channel changes preserve compatible assignees and flag incompatible assignees and dependencies without silent loss', () => {
  const steps = [
    step({ key: 's1', assignee: 'elisa', needs: ['m-gen-1'] }),
    step({ key: 's2', assignee: 'pietro', needs: ['s1', 'm-gen-2'] }),
  ]
  const needOrigins = {
    'm-gen-1': { channel: 'generale', text: 'Preparare la demo' },
    'm-gen-2': { channel: 'generale', text: 'Controllare i prezzi' },
  }

  const inRiservato = { channel: 'riservato', assignable: assignableHandles(directory, 'riservato'), needOrigins }
  assert.equal(inRiservato.assignable.has('elisa'), true)
  assert.equal(inRiservato.assignable.has('pietro'), false)
  assert.equal(inRiservato.assignable.has('lettore'), false)
  assert.deepEqual(incompatibleNeedsOf(steps[1], steps, 'riservato', needOrigins), ['m-gen-2'])

  assert.deepEqual(planIncompatibilities(steps, inRiservato), {
    assignees: ['pietro'],
    needs: [
      { id: 'm-gen-1', channel: 'generale', text: 'Preparare la demo' },
      { id: 'm-gen-2', channel: 'generale', text: 'Controllare i prezzi' },
    ],
  })
  assert.equal(stepProblem(steps[0], steps, inRiservato), '1 dipendenza appartiene a un altro canale')
  assert.equal(stepProblem(steps[1], steps, inRiservato), '@pietro non è disponibile in #riservato')

  const backInGenerale = { channel: 'generale', assignable: assignableHandles(directory, 'generale'), needOrigins }
  assert.deepEqual(planIncompatibilities(steps, backInGenerale), { assignees: [], needs: [] })
  assert.equal(stepProblem(steps[0], steps, backInGenerale), null)
  assert.equal(stepProblem(steps[1], steps, backInGenerale), null)

  const cleaned = removeIncompatibleFromSteps(steps, inRiservato)
  assert.deepEqual(
    cleaned.map(({ key, assignee, needs }) => ({ key, assignee, needs })),
    [
      { key: 's1', assignee: 'elisa', needs: [] },
      { key: 's2', assignee: null, needs: ['s1'] },
    ]
  )
  assert.deepEqual(planIncompatibilities(cleaned, inRiservato), { assignees: [], needs: [] })
})

test('enter inserts a newline on coarse pointers and submits on desktop single-step or modifier enter', () => {
  const enter = { key: 'Enter', shiftKey: false, metaKey: false, ctrlKey: false, isComposing: false, defaultPrevented: false }
  assert.equal(shouldSubmitOnEnter(enter, { menuOpen: false, multiStep: false, coarsePointer: false }), true)
  assert.equal(shouldSubmitOnEnter(enter, { menuOpen: false, multiStep: false, coarsePointer: true }), false)
  assert.equal(shouldSubmitOnEnter({ ...enter, shiftKey: true }, { menuOpen: false, multiStep: false, coarsePointer: false }), false)
  assert.equal(shouldSubmitOnEnter(enter, { menuOpen: false, multiStep: true, coarsePointer: false }), false)
  assert.equal(shouldSubmitOnEnter({ ...enter, metaKey: true }, { menuOpen: false, multiStep: false, coarsePointer: true }), true)
  assert.equal(shouldSubmitOnEnter({ ...enter, ctrlKey: true }, { menuOpen: false, multiStep: true, coarsePointer: false }), true)
  assert.equal(shouldSubmitOnEnter({ ...enter, isComposing: true }, { menuOpen: false, multiStep: false, coarsePointer: false }), false)
  assert.equal(shouldSubmitOnEnter(enter, { menuOpen: true, multiStep: false, coarsePointer: false }), false)
})
