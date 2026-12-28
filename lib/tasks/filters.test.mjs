import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  activeSecondaryFilters,
  contextualFilterOptions,
  isFiltering,
  matchesDue,
  matchesFilters,
  matchesPerson,
  matchesStatus,
  MY_AGENTS,
  NO_FILTERS,
  NO_PROJECT,
  UNASSIGNED,
} from './filters.ts'
import { DEFAULT_FIELDS } from './labels.ts'

const actor = (handle, name, extra = {}) => ({
  handle,
  name,
  kind: extra.via ? 'external-agent' : 'human',
  listed: true,
  ...extra,
})

const giulia = actor('giulia', 'Giulia Bianchi')
const elisa = actor('elisa', 'Elisa Verdi')
const collaudo = actor('collaudo--giulia', 'Collaudo', { via: 'giulia' })
const atlante = actor('atlante--elisa', 'Atlante', { via: 'elisa' })

const makeTask = (id, fields = {}) => ({
  ...DEFAULT_FIELDS,
  id,
  channel: 'generale',
  text: `Task ${id}`,
  state: 'ready',
  createdAt: '2026-03-01T09:00:00Z',
  creator: giulia,
  assignee: null,
  workingBy: null,
  claimUntil: null,
  epoch: 1,
  blocked: null,
  stop: null,
  expected: null,
  result: null,
  reason: null,
  needs: [],
  replies: 0,
  waitsForYou: false,
  can: {},
  ...fields,
})

const perspective = { viewer: 'giulia', today: '2026-03-29' }

test('status filter preserves decision, open, state and closed rules', () => {
  const ready = makeTask('1', { state: 'ready' })
  const claimed = makeTask('2', { state: 'claimed' })
  const blockedDecision = makeTask('3', { state: 'blocked', waitsForYou: true })
  const failedDecision = makeTask('4', { state: 'failed', waitsForYou: true })
  const failedPlain = makeTask('5', { state: 'failed', waitsForYou: false })
  const completed = makeTask('6', { state: 'completed' })
  const canceled = makeTask('7', { state: 'canceled' })
  const all = [ready, claimed, blockedDecision, failedDecision, failedPlain, completed, canceled]

  const matching = (status) => all.filter((task) => matchesStatus(task, status, perspective)).map((task) => task.id)

  assert.deepEqual(matching('all'), ['1', '2', '3', '4', '5', '6', '7'])
  assert.deepEqual(matching('open'), ['1', '2', '3', '4'])
  assert.deepEqual(matching('decision'), ['3', '4'])
  assert.deepEqual(matching('blocked'), ['3'])
  assert.deepEqual(matching('failed'), ['4', '5'])
  assert.deepEqual(matching('done'), ['6', '7'])
})

test('person filter handles viewer, my agents, unassigned and individual handles', () => {
  const mine = makeTask('1', { assignee: giulia })
  const myAgentAssigned = makeTask('2', { assignee: collaudo })
  const myAgentWorking = makeTask('3', { assignee: elisa, workingBy: collaudo })
  const otherAgent = makeTask('4', { assignee: atlante })
  const unassigned = makeTask('5')
  const all = [mine, myAgentAssigned, myAgentWorking, otherAgent, unassigned]

  const matching = (person) => all.filter((task) => matchesPerson(task, person, 'giulia')).map((task) => task.id)

  assert.deepEqual(matching(''), ['1', '2', '3', '4', '5'])
  assert.deepEqual(matching('giulia'), ['1'])
  assert.deepEqual(matching(MY_AGENTS), ['2', '3'])
  assert.deepEqual(matching(UNASSIGNED), ['5'])
  assert.deepEqual(matching('elisa'), ['3'])
  assert.deepEqual(matching('collaudo--giulia'), ['2', '3'])
})

test('due filter evaluates overdue, today, next 7 days across month boundaries, scheduled and none', () => {
  const pastOpen = makeTask('1', { due: '2026-03-28', state: 'ready' })
  const pastClosed = makeTask('2', { due: '2026-03-28', state: 'completed' })
  const dueToday = makeTask('3', { due: '2026-03-29', state: 'claimed' })
  const dueNextWeek = makeTask('4', { due: '2026-04-05', state: 'ready' })
  const dueLater = makeTask('5', { due: '2026-04-06', state: 'ready' })
  const withoutDue = makeTask('6', { due: '' })
  const all = [pastOpen, pastClosed, dueToday, dueNextWeek, dueLater, withoutDue]

  const matching = (due, today = '2026-03-29') => all.filter((task) => matchesDue(task, due, today)).map((task) => task.id)

  assert.deepEqual(matching('overdue'), ['1'])
  assert.deepEqual(matching('today'), ['3'])
  assert.deepEqual(matching('week'), ['3', '4'])
  assert.deepEqual(matching('scheduled'), ['1', '2', '3', '4', '5'])
  assert.deepEqual(matching('none'), ['6'])
  assert.deepEqual(matching('overdue', ''), [])
  assert.deepEqual(matching('today', ''), [])
  assert.deepEqual(matching('week', ''), [])
  assert.deepEqual(matching('scheduled', ''), ['1', '2', '3', '4', '5'])
  assert.deepEqual(matching('none', ''), ['6'])
})

test('filters combine across status, person, priority, due, channel, project and query', () => {
  const target = makeTask('1', {
    channel: 'design',
    project: 'Apollo',
    priority: 'urgent',
    due: '2026-03-28',
    state: 'blocked',
    waitsForYou: true,
    assignee: collaudo,
    text: 'Rivedere il listino prezzi',
  })
  const wrongPriority = makeTask('2', { ...target, id: '2', priority: 'high' })
  const wrongChannel = makeTask('3', { ...target, id: '3', channel: 'generale' })
  const wrongProject = makeTask('4', { ...target, id: '4', project: '' })
  const wrongPerson = makeTask('5', { ...target, id: '5', assignee: atlante })
  const all = [target, wrongPriority, wrongChannel, wrongProject, wrongPerson]

  const combined = {
    ...NO_FILTERS,
    status: 'decision',
    person: MY_AGENTS,
    priority: 'urgent',
    due: 'overdue',
    channel: 'design',
    project: 'Apollo',
    query: 'listino',
  }
  assert.deepEqual(
    all.filter((task) => matchesFilters(task, combined, perspective)).map((task) => task.id),
    ['1']
  )

  const noProjectOnly = { ...NO_FILTERS, project: NO_PROJECT }
  assert.deepEqual(
    all.filter((task) => matchesFilters(task, noProjectOnly, perspective)).map((task) => task.id),
    ['4']
  )
})

test('activeSecondaryFilters and isFiltering track every active filter for reset and collapsed summary', () => {
  assert.equal(isFiltering(NO_FILTERS, 'all'), false)
  assert.equal(isFiltering({ ...NO_FILTERS, status: 'open' }, 'open'), false)
  assert.equal(isFiltering({ ...NO_FILTERS, status: 'all' }, 'open'), true)
  assert.equal(isFiltering({ ...NO_FILTERS, query: 'demo' }, 'all'), true)
  assert.deepEqual(activeSecondaryFilters(NO_FILTERS), [])

  const active = {
    ...NO_FILTERS,
    person: MY_AGENTS,
    priority: 'urgent',
    due: 'overdue',
    channel: 'design',
    project: NO_PROJECT,
  }
  assert.deepEqual(activeSecondaryFilters(active), ['person', 'priority', 'due', 'channel', 'project'])
  assert.equal(isFiltering(active, 'all'), true)
})

test('contextualFilterOptions hides non-narrowing dimensions and shows only present options', () => {
  const uniform = [makeTask('1'), makeTask('2')]
  const minimal = contextualFilterOptions(uniform, NO_FILTERS, {
    ...perspective,
    defaultStatus: 'all',
    hidden: { channel: false, person: false, project: false },
  })
  assert.deepEqual(minimal.statuses, ['all', 'ready'])
  assert.equal(minimal.people.visible, false)
  assert.equal(minimal.showPriority, false)
  assert.equal(minimal.showDue, false)
  assert.equal(minimal.showChannel, false)
  assert.equal(minimal.projects.visible, false)
  assert.equal(minimal.hasMore, false)

  const varied = [
    makeTask('1', {
      channel: 'generale',
      project: 'Apollo',
      priority: 'urgent',
      due: '2026-03-28',
      state: 'blocked',
      waitsForYou: true,
      assignee: giulia,
    }),
    makeTask('2', {
      channel: 'design',
      project: '',
      priority: 'normal',
      due: '',
      state: 'completed',
      assignee: collaudo,
    }),
    makeTask('3', {
      channel: 'generale',
      project: 'Borea',
      priority: 'normal',
      due: '2026-03-29',
      state: 'ready',
      assignee: elisa,
    }),
  ]
  const rich = contextualFilterOptions(varied, NO_FILTERS, {
    ...perspective,
    defaultStatus: 'all',
    hidden: { channel: false, person: false, project: false },
  })
  assert.deepEqual(rich.statuses, ['all', 'open', 'ready', 'blocked', 'decision', 'done'])
  assert.equal(rich.people.visible, true)
  assert.equal(rich.people.hasMe, true)
  assert.equal(rich.people.hasMyAgents, true)
  assert.equal(rich.people.hasUnassigned, false)
  assert.deepEqual(
    rich.people.others.map((item) => item.handle),
    ['collaudo--giulia', 'elisa']
  )
  assert.equal(rich.showPriority, true)
  assert.deepEqual(rich.priorities, ['urgent', 'normal'])
  assert.equal(rich.showDue, true)
  assert.deepEqual(rich.dues, ['overdue', 'today', 'week', 'scheduled', 'none'])
  assert.equal(rich.showChannel, true)
  assert.deepEqual(rich.channels, ['design', 'generale'])
  assert.equal(rich.projects.visible, true)
  assert.equal(rich.projects.hasNone, true)
  assert.deepEqual(rich.projects.names, ['Apollo', 'Borea'])
  assert.equal(rich.hasMore, true)
})

test('contextualFilterOptions respects mode-hidden filters and retains active selections', () => {
  const tasks = [makeTask('1', { channel: 'generale', project: 'Apollo', priority: 'normal', assignee: giulia })]
  const active = {
    ...NO_FILTERS,
    status: 'failed',
    person: MY_AGENTS,
    priority: 'urgent',
    due: 'overdue',
    channel: 'design',
    project: 'Zeta',
  }
  const options = contextualFilterOptions(tasks, active, {
    ...perspective,
    defaultStatus: 'open',
    hidden: { channel: true, person: false, project: true },
  })

  assert.deepEqual(options.statuses, ['all', 'open', 'ready', 'failed'])
  assert.equal(options.people.visible, true)
  assert.equal(options.people.hasMyAgents, true)
  assert.equal(options.showPriority, true)
  assert.deepEqual(options.priorities, ['urgent', 'normal'])
  assert.equal(options.showDue, true)
  assert.deepEqual(options.dues, ['overdue'])
  assert.equal(options.showChannel, false)
  assert.equal(options.projects.visible, false)
  assert.equal(options.hasMore, true)
})
