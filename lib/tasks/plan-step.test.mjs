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
  text: 'Write the note',
  expected: '',
  assignee: null,
  needs: [],
  ...overrides,
})

const directory = {
  viewer: 'giulia',
  channels: [
    { name: 'general', isPrivate: false, audience: 'Read by the whole Team' },
    { name: 'confidential', isPrivate: true, audience: 'Private · Giulia, Elisa' },
  ],
  everyone: {
    people: [
      { handle: 'giulia', name: 'Giulia', kind: 'human' },
      { handle: 'elisa', name: 'Elisa', kind: 'human' },
      { handle: 'pietro', name: 'Pietro', kind: 'human' },
    ],
    agents: [
      { handle: 'dev', name: 'Dev', kind: 'agent', canWrite: true },
      { handle: 'reader', name: 'Reader', kind: 'external-agent', canWrite: false },
    ],
  },
  private: {
    confidential: {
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
    step({ key: 's1', assignee: 'elisa', needs: ['m-general-1'] }),
    step({ key: 's2', assignee: 'pietro', needs: ['s1', 'm-general-2'] }),
  ]
  const needOrigins = {
    'm-general-1': { channel: 'general', text: 'Prepare the demo' },
    'm-general-2': { channel: 'general', text: 'Check the prices' },
  }

  const inConfidential = { channel: 'confidential', assignable: assignableHandles(directory, 'confidential'), needOrigins }
  assert.equal(inConfidential.assignable.has('elisa'), true)
  assert.equal(inConfidential.assignable.has('pietro'), false)
  assert.equal(inConfidential.assignable.has('reader'), false)
  assert.deepEqual(incompatibleNeedsOf(steps[1], steps, 'confidential', needOrigins), ['m-general-2'])

  assert.deepEqual(planIncompatibilities(steps, inConfidential), {
    assignees: ['pietro'],
    needs: [
      { id: 'm-general-1', channel: 'general', text: 'Prepare the demo' },
      { id: 'm-general-2', channel: 'general', text: 'Check the prices' },
    ],
  })
  assert.equal(stepProblem(steps[0], steps, inConfidential), '1 dependency belongs to another channel')
  assert.equal(stepProblem(steps[1], steps, inConfidential), '@pietro is not available in #confidential')

  const backInGeneral = { channel: 'general', assignable: assignableHandles(directory, 'general'), needOrigins }
  assert.deepEqual(planIncompatibilities(steps, backInGeneral), { assignees: [], needs: [] })
  assert.equal(stepProblem(steps[0], steps, backInGeneral), null)
  assert.equal(stepProblem(steps[1], steps, backInGeneral), null)

  const cleaned = removeIncompatibleFromSteps(steps, inConfidential)
  assert.deepEqual(
    cleaned.map(({ key, assignee, needs }) => ({ key, assignee, needs })),
    [
      { key: 's1', assignee: 'elisa', needs: [] },
      { key: 's2', assignee: null, needs: ['s1'] },
    ]
  )
  assert.deepEqual(planIncompatibilities(cleaned, inConfidential), { assignees: [], needs: [] })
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
