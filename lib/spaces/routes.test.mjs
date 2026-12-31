import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from './identity.ts'
import {
  accessPath,
  agentSettingsPath,
  channelPath,
  channelTasksPath,
  entryPath,
  hasSchedulesNotice,
  inboxPath,
  onboardingPath,
  openPath,
  pagedPath,
  parseJump,
  parsePages,
  peoplePath,
  personPath,
  projectPath,
  projectsPath,
  returnTo,
  scheduledPath,
  schedulesNoticePath,
  spaceEntry,
  spacePath,
  spaceReturn,
  threadIn,
  threadPath,
  workPath,
} from './routes.ts'

const space = 's-0123456789abcdef01234567'

test('every address of a space starts with its slug', () => {
  for (const slug of [INTERNAL, space]) {
    const addresses = {
      '': spacePath(slug),
      '/c/copy': channelPath(slug, 'copy'),
      '/c/copy/task': channelTasksPath(slug, 'copy'),
      '/c/copy/conversation/m-1': threadPath(slug, 'copy', 'm-1'),
      '/open/m-1': openPath(slug, 'm-1'),
      '/inbox': inboxPath(slug, 'all'),
      '/inbox/unread': inboxPath(slug, 'unread'),
      '/inbox/snoozed': inboxPath(slug, 'snoozed'),
      '/work': workPath(slug),
      '/projects': projectsPath(slug),
      '/projects/Release': projectPath(slug, 'Release'),
      '/scheduled': scheduledPath(slug),
      '/people': peoplePath(slug),
      '/people/giulia': personPath(slug, 'giulia'),
      '/access': accessPath(slug),
      '/c/general?notice=scheduled': schedulesNoticePath(slug),
    }
    for (const [rest, address] of Object.entries(addresses)) {
      assert.equal(address, `/spaces/${slug}${rest}`)
    }
    assert.equal(agentSettingsPath(slug), `/settings/agents?space=${slug}`)
    assert.equal(onboardingPath(slug), `/onboarding?space=${slug}`)
  }
})

test('a space opens on its first page, and Access when it is closed', () => {
  const internal = { path: INTERNAL, status: 'active' }
  const aurora = { path: space, status: 'active' }
  assert.equal(spaceEntry(internal), '/spaces/internal/c/general')
  assert.equal(spaceEntry(aurora), `/spaces/${space}/c/general`)
  assert.equal(spaceEntry({ ...aurora, status: 'paused' }), `/spaces/${space}/access`)
  assert.equal(entryPath([internal]), '/spaces/internal/c/general')
  assert.equal(entryPath([internal, aurora]), '/spaces')
  assert.equal(entryPath([]), '/spaces')
})

test('a return target names a message, not a channel, and accepts Internal', () => {
  for (const slug of [INTERNAL, space]) {
    const target = { space: slug, href: `/spaces/${slug}/open/m-1`, query: `space=${slug}&message=m-1` }
    assert.deepEqual(returnTo(slug, { message: 'm-1' }), target)
    assert.deepEqual(spaceReturn(Object.fromEntries(new URLSearchParams(target.query))), target)
    assert.deepEqual(returnTo(slug, { agents: true }), {
      space: slug,
      href: `/settings/agents?space=${slug}`,
      query: `space=${slug}&agents=1`,
    })
    assert.equal(returnTo(slug)?.href, `/spaces/${slug}/c/general`)
  }
  assert.equal(returnTo('elsewhere'), null)
})

test('a thread link carries each jump as its own query key', () => {
  const channel = channelPath(INTERNAL, 'general')
  assert.equal(threadIn('/inbox', 'm-1'), '/inbox/conversation/m-1')
  assert.equal(threadIn('/inbox/unread', 'm-1', { unread: 'r-2' }), '/inbox/unread/conversation/m-1?unread=r-2')
  assert.equal(threadIn(channel, 'm-1', { find: 'release notes' }), `${channel}/conversation/m-1?find=release+notes`)
  assert.equal(threadIn('/work', 'm-1', { all: true }), '/work/conversation/m-1?all=1')
  assert.equal(threadIn(channel, 'm-1', { pages: 3 }), `${channel}/conversation/m-1?pages=3`)
  assert.equal(threadIn(channel, 'm-1', { pages: 1 }), `${channel}/conversation/m-1`)
  assert.deepEqual(parseJump({ find: 'note', unread: ['r-2', 'r-3'], all: '1' }), { find: 'note', unread: 'r-2', all: true })
  assert.deepEqual(parseJump({ find: '', all: '0' }), { find: undefined, unread: undefined })
})

test('a channel feed keeps its depth in the URL, between one and the page limit', () => {
  const channel = channelPath(INTERNAL, 'general')
  assert.equal(pagedPath(channel, 2), `${channel}?pages=2`)
  assert.equal(pagedPath(channel, 1), channel)
  assert.equal(pagedPath(channel), channel)
  assert.equal(parsePages({ pages: '3' }), 3)
  assert.equal(parsePages({ pages: ['4', '5'] }), 4)
  assert.equal(parsePages({ pages: '99' }), 10)
  for (const pages of ['0', '-2', '2.5', 'all', undefined]) {
    assert.equal(parsePages({ pages }), 1)
  }
  assert.deepEqual(parseJump({ pages: '3', find: 'note' }), { find: 'note', unread: undefined, pages: 3 })
  assert.deepEqual(parseJump({ pages: '1' }), { find: undefined, unread: undefined })
})

test('a project name survives the trip through its path', () => {
  for (const name of ['Plan Café & support', 'Q1 / Q2']) {
    const path = projectPath(INTERNAL, name)
    assert.equal(path.split('/').length, 5)
    assert.equal(decodeURIComponent(path.split('/').at(-1)), name)
  }
})

test('leaving a channel while schedules may still run lands home with a notice only that page reads', () => {
  const [path, query] = schedulesNoticePath(INTERNAL).split('?')
  assert.equal(path, '/spaces/internal/c/general')
  assert.equal(hasSchedulesNotice(Object.fromEntries(new URLSearchParams(query))), true)
  assert.equal(hasSchedulesNotice({ notice: 'other' }), false)
  assert.equal(hasSchedulesNotice({}), false)
})
