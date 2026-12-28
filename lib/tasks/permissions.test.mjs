import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { mayEditMessage, taskAssignee, taskPermissions } from './permissions.ts'
import { currentTask, TASK_STATES } from './state.ts'

const PRINCIPAL = 'project:one'
const actor = (profile) => `${PRINCIPAL}+${profile}`

const task = (fields = {}, by = 'anna') => ({
  by: { principal: PRINCIPAL, profile: by },
  labels: {},
  task: { state: 'ready', owner: PRINCIPAL, by: actor(by), for: null, claim: null, blocked: null, epoch: 1, ...fields },
})

const FOR_DEV = { for: actor('dev') }
const QUESTION = { state: 'blocked', blocked: { kind: 'needs_input', reason: 'Quale logo?' } }
const EDITED = { state: 'blocked', blocked: { kind: 'edited', reason: '' } }
const DECISION = { state: 'blocked', blocked: { kind: 'awaiting_approval', reason: 'In attesa del referente.' } }
const claimedBy = (profile) => ({
  state: 'claimed',
  claim: { actor: actor(profile), until: new Date(Date.now() + 60_000).toISOString() },
})

const viewer = (handle, side, { profile = handle, manager = false, agents = [], space = 's-1' } = {}) => ({
  space: { id: space, side, manager },
  profile,
  person: { userId: `user-${handle}`, handle },
  agents: new Set(agents),
})

const agentOf = (handle, side, name, options) => viewer(handle, side, { ...options, profile: `${name}--${handle}` })

const AGENTS = ['atlante--anna', 'bozze--anna', 'revisione--luca', 'agenda--giulia', 'note--bruno']
const identities = new Map(AGENTS.map((profile) => [profile, { userId: `user-${profile.split('--')[1]}` }]))

const PEOPLE = {
  luca: viewer('luca', 'team'),
  'revisione--luca': agentOf('luca', 'team', 'revisione'),
  giulia: viewer('giulia', 'team', { manager: true }),
  'agenda--giulia': agentOf('giulia', 'team', 'agenda', { manager: true }),
  anna: viewer('anna', 'client'),
  'atlante--anna': agentOf('anna', 'client', 'atlante'),
  bruno: viewer('bruno', 'client'),
  'note--bruno': agentOf('bruno', 'client', 'note'),
}
const TEAM = ['luca', 'revisione--luca', 'giulia', 'agenda--giulia']
const MANAGER = ['giulia', 'agenda--giulia']
const CREATOR = ['anna', 'atlante--anna']
const EVERYONE = Object.keys(PEOPLE)

const edits = (who, root) => mayEditMessage(who, root, PRINCIPAL)

const may = (right, root, facts) => EVERYONE.filter((name) => taskPermissions(root, PEOPLE[name], { identities, ...facts })[right])

const rightsOf = (root, who, facts) =>
  Object.entries(taskPermissions(root, who, { identities, ...facts }))
    .filter(([, granted]) => granted)
    .map(([right]) => right)

const DEV_WORK = new Set(['handToDev', 'answerInThread', 'reopen', 'redispatch'])
const given = (fields, who, by) => rightsOf(task({ ...FOR_DEV, ...fields }, by), who).filter((right) => DEV_WORK.has(right))

const CHANGES = new Set(['assign', 'needs', 'edit', 'cancel'])
const changes = (state) => rightsOf(task({ state }), PEOPLE.anna).filter((right) => CHANGES.has(right))

const decision = (fields = {}) => ({
  status: 'waiting',
  requestedBy: 'revisione--luca',
  expiresAt: new Date(Date.now() + 60_000),
  ...fields,
})
const OVER = { expiresAt: new Date(Date.now() - 60_000) }

test('the Team takes any task without an assignee, a client only a task assigned to them', () => {
  assert.deepEqual(may('claim', task()), TEAM)
  for (const name of EVERYONE) {
    assert.deepEqual(may('claim', task({ for: actor(name) })), [name])
  }
  for (const state of TASK_STATES.filter((other) => other !== 'ready')) {
    assert.deepEqual(may('claim', task({ state })), [], state)
  }
})

test('the Team changes and reassigns every task they read, a client only what they or their agents created', () => {
  for (const right of ['edit', 'assign', 'needs']) {
    assert.deepEqual(may(right, task()), [...TEAM, ...CREATOR], right)
    assert.deepEqual(may(right, task({}, 'bozze--anna')), [...TEAM, ...CREATOR], right)
    assert.deepEqual(may(right, task({}, 'luca')), TEAM, right)
  }
  assert.deepEqual(may('reopen', task({ state: 'failed' })), [...TEAM, ...CREATOR])
})

test('whoever created a task, their agents and the manager cancel it or answer its question', () => {
  for (const state of ['ready', 'waiting', 'claimed', 'blocked']) {
    assert.deepEqual(may('cancel', task({ state })), [...MANAGER, ...CREATOR], state)
  }
  for (const hold of [QUESTION, EDITED]) {
    assert.deepEqual(may('unblock', task(hold)), [...MANAGER, ...CREATOR])
    assert.deepEqual(may('unblock', task(hold, 'revisione--luca')), TEAM)
  }
  assert.deepEqual(may('cancel', task({}, 'atlante--anna')), [...MANAGER, ...CREATOR])
  assert.deepEqual(may('unblock', task()), [])
})

test('open work can be rerouted, claimed work only edited or cancelled, and finished work not at all', () => {
  for (const state of ['waiting', 'ready', 'blocked']) {
    assert.deepEqual(changes(state), ['assign', 'needs', 'edit', 'cancel'], state)
  }
  assert.deepEqual(changes('claimed'), ['edit', 'cancel'])
  for (const state of ['completed', 'failed', 'canceled']) {
    assert.deepEqual(changes(state), [], state)
  }
})

test('a question is asked by whoever holds the task, or by its creator while nobody does', () => {
  assert.deepEqual(may('question', task()), CREATOR)
  assert.deepEqual(may('question', task({ state: 'waiting' })), CREATOR)
  assert.deepEqual(may('question', task(claimedBy('revisione--luca'))), ['revisione--luca'])
  for (const right of ['held', 'complete', 'ask']) {
    assert.deepEqual(may(right, task(claimedBy('revisione--luca'))), ['revisione--luca'], right)
  }
})

test('the manager outside a private channel reassigns, unblocks and cancels its tasks, and nothing else', () => {
  const outside = (fields, facts) => rightsOf(task(fields), PEOPLE.giulia, { reads: false, ...facts })
  assert.deepEqual(outside(), ['assign', 'cancel'])
  assert.deepEqual(outside(claimedBy('giulia')), ['cancel'])
  assert.deepEqual(outside(QUESTION), ['unblock', 'assign', 'cancel'])
  assert.deepEqual(outside(DECISION, { decision: decision() }), ['stopped', 'frozen', 'withdraw', 'cancel'])
  assert.deepEqual(outside({ state: 'failed' }), [])
  assert.deepEqual(rightsOf(task(QUESTION, 'luca'), PEOPLE.luca, { reads: false }), [])
})

test('nobody unblocks a task that waits for a formal decision, and nobody changes the proposal under evaluation', () => {
  const root = task(DECISION)
  for (const evaluated of [decision(), decision({ status: 'preparing' }), decision({ status: 'answered', ...OVER })]) {
    for (const right of ['unblock', 'answerInThread', 'assign', 'needs', 'edit', 'claim', 'complete', 'question']) {
      assert.deepEqual(may(right, root, { decision: evaluated }), [], `${right} while ${evaluated.status}`)
    }
    assert.deepEqual(may('cancel', root, { decision: evaluated }), [...MANAGER, ...CREATOR])
  }
  const toRenew = [undefined, decision(OVER), decision({ status: 'revision' }), decision({ status: 'superseded' })]
  for (const settled of toRenew) {
    assert.deepEqual(may('unblock', root, { decision: settled }), [])
    assert.deepEqual(may('edit', root, { decision: settled }), [...TEAM, ...CREATOR])
    assert.deepEqual(may('assign', root, { decision: settled }), [...TEAM, ...CREATOR])
  }
})

test('the person who asked for a decision, or their agents, renews it, and the manager can withdraw it too', () => {
  const root = task(DECISION)
  const luca = ['luca', 'revisione--luca']
  for (const pending of [decision(), decision(OVER), decision({ status: 'revision' })]) {
    assert.deepEqual(may('ask', root, { decision: pending }), luca)
    assert.deepEqual(may('withdraw', root, { decision: pending }), TEAM)
  }
  assert.deepEqual(may('ask', root, { decision: decision({ status: 'answered' }) }), [])
  assert.deepEqual(may('withdraw', root), MANAGER)
  assert.deepEqual(may('withdraw', task(QUESTION), { decision: decision() }), [])
})

test('only whoever may give work to Dev hands it a task, retries it with Dev or answers it', () => {
  const giver = viewer('luca', 'team', { agents: ['dev'] })
  const stranger = viewer('luca', 'team')
  for (const by of ['luca', 'anna']) {
    assert.deepEqual(given({}, giver, by), ['handToDev', 'redispatch'])
    assert.deepEqual(given({ state: 'failed' }, giver, by), ['handToDev', 'reopen', 'redispatch'])
    assert.deepEqual(given(QUESTION, giver, by), ['handToDev', 'answerInThread'])
    assert.deepEqual(given(EDITED, giver, by), ['handToDev', 'answerInThread'])
    assert.deepEqual(given(DECISION, giver, by), ['handToDev'])
  }
  for (const state of ['waiting', 'claimed', 'canceled', 'completed']) {
    assert.deepEqual(given({ state }, giver), ['handToDev'], state)
  }
  for (const fields of [{}, QUESTION, EDITED, DECISION]) {
    assert.deepEqual(given(fields, stranger), [])
  }
  assert.deepEqual(rightsOf(task({ state: 'failed' }), giver), ['handToDev', 'reopen'])
})

test('everything else on a task of Dev follows the same table', () => {
  assert.deepEqual(may('claim', task(FOR_DEV)), [])
  assert.deepEqual(may('unblock', task({ ...FOR_DEV, ...QUESTION })), [])
  assert.deepEqual(may('question', task(FOR_DEV)), [])
  for (const stopped of [QUESTION, DECISION]) {
    assert.deepEqual(may('complete', task({ ...FOR_DEV, ...stopped })), [])
  }
  for (const right of ['assign', 'edit', 'needs', 'complete']) {
    assert.deepEqual(may(right, task(FOR_DEV)), [...TEAM, ...CREATOR], right)
  }
  assert.deepEqual(may('cancel', task(FOR_DEV)), [...MANAGER, ...CREATOR])
  assert.deepEqual(may('reopen', task({ ...FOR_DEV, state: 'failed' })), [...TEAM, ...CREATOR])
  assert.deepEqual(may('redispatch', task({ ...FOR_DEV, state: 'failed' })), [])
})

test('a task that Dev created belongs to the manager', () => {
  assert.deepEqual(may('cancel', task({}, 'dev')), MANAGER)
  assert.deepEqual(may('unblock', task(QUESTION, 'dev')), MANAGER)
  assert.deepEqual(may('edit', task({}, 'dev')), TEAM)
})

test('the rights depend on side and role, never on which space it is', () => {
  const holds = [
    ...TASK_STATES.map((state) => ({ state })),
    claimedBy('luca'),
    QUESTION,
    EDITED,
    DECISION,
    FOR_DEV,
    { ...FOR_DEV, ...QUESTION },
  ]
  for (const manager of [false, true]) {
    for (const agents of [[], ['dev']]) {
      for (const root of holds.flatMap((fields) => [task(fields), task(fields, 'luca')])) {
        const [internal, shared] = [INTERNAL, 's-1'].map((space) =>
          rightsOf(root, viewer('luca', 'team', { manager, agents, space }), { decision: decision() })
        )
        assert.deepEqual(internal, shared)
      }
    }
  }
})

test('the text of an open task of Dev is an instruction, so its author changes it only if they may give Dev work', () => {
  const [author, giver] = [viewer('anna', 'client'), viewer('anna', 'client', { agents: ['dev'] })]
  assert.equal(edits(author, task(FOR_DEV)), false)
  assert.equal(edits(giver, task(FOR_DEV)), true)
  assert.equal(edits(author, task({ ...FOR_DEV, state: 'completed' })), true)
  assert.equal(edits(author, task()), true)
  assert.equal(edits(author, { ...task(), task: null }), true)
  assert.equal(edits(giver, task({}, 'luca')), false)
})

test('a reserved or label-only Dev assignment is of Dev, even during a label change', () => {
  assert.equal(taskAssignee({ task: { for: 'project:one+dev' }, labels: { assegnato: 'mara' } }), 'dev')
  assert.equal(taskAssignee({ task: { for: null }, labels: { assegnato: 'dev' } }), 'dev')
  assert.equal(taskAssignee({ task: { for: 'project:one+devops' }, labels: { assegnato: 'mara' } }), 'mara')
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
