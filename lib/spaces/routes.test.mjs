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
      '/c/testi': channelPath(slug, 'testi'),
      '/c/testi/task': channelTasksPath(slug, 'testi'),
      '/c/testi/conversazione/m-1': threadPath(slug, 'testi', 'm-1'),
      '/apri/m-1': openPath(slug, 'm-1'),
      '/posta': inboxPath(slug, 'all'),
      '/posta/da-leggere': inboxPath(slug, 'unread'),
      '/posta/posticipate': inboxPath(slug, 'snoozed'),
      '/lavoro': workPath(slug),
      '/progetti': projectsPath(slug),
      '/progetti/Rilascio': projectPath(slug, 'Rilascio'),
      '/programmati': scheduledPath(slug),
      '/persone': peoplePath(slug),
      '/persone/giulia': personPath(slug, 'giulia'),
      '/accessi': accessPath(slug),
      '/c/generale?avviso=programmati': schedulesNoticePath(slug),
    }
    for (const [rest, address] of Object.entries(addresses)) {
      assert.equal(address, `/spazi/${slug}${rest}`)
    }
    assert.equal(agentSettingsPath(slug), `/settings/agents?spazio=${slug}`)
    assert.equal(onboardingPath(slug), `/onboarding?spazio=${slug}`)
  }
})

test('a space opens on its first page, and Accessi when it is closed', () => {
  const interno = { path: INTERNAL, status: 'active' }
  const aurora = { path: space, status: 'active' }
  assert.equal(spaceEntry(interno), '/spazi/interno/c/generale')
  assert.equal(spaceEntry(aurora), `/spazi/${space}/c/generale`)
  assert.equal(spaceEntry({ ...aurora, status: 'paused' }), `/spazi/${space}/accessi`)
  assert.equal(entryPath([interno]), '/spazi/interno/c/generale')
  assert.equal(entryPath([interno, aurora]), '/spazi')
  assert.equal(entryPath([]), '/spazi')
})

test('a return target names a message, not a channel, and accepts Interno', () => {
  for (const slug of [INTERNAL, space]) {
    const target = { space: slug, href: `/spazi/${slug}/apri/m-1`, query: `spazio=${slug}&messaggio=m-1` }
    assert.deepEqual(returnTo(slug, { message: 'm-1' }), target)
    assert.deepEqual(spaceReturn(Object.fromEntries(new URLSearchParams(target.query))), target)
    assert.deepEqual(returnTo(slug, { agents: true }), {
      space: slug,
      href: `/settings/agents?spazio=${slug}`,
      query: `spazio=${slug}&agenti=1`,
    })
    assert.equal(returnTo(slug)?.href, `/spazi/${slug}/c/generale`)
  }
  assert.equal(returnTo('altrove'), null)
})

test('a thread link carries each jump as its own query key', () => {
  const channel = channelPath(INTERNAL, 'generale')
  assert.equal(threadIn('/posta', 'm-1'), '/posta/conversazione/m-1')
  assert.equal(threadIn('/posta/da-leggere', 'm-1', { unread: 'r-2' }), '/posta/da-leggere/conversazione/m-1?da-leggere=r-2')
  assert.equal(threadIn(channel, 'm-1', { find: 'note di rilascio' }), `${channel}/conversazione/m-1?cerca=note+di+rilascio`)
  assert.equal(threadIn('/lavoro', 'm-1', { all: true }), '/lavoro/conversazione/m-1?tutte=1')
  assert.equal(threadIn(channel, 'm-1', { pages: 3 }), `${channel}/conversazione/m-1?pagine=3`)
  assert.equal(threadIn(channel, 'm-1', { pages: 1 }), `${channel}/conversazione/m-1`)
  assert.deepEqual(parseJump({ cerca: 'note', 'da-leggere': ['r-2', 'r-3'], tutte: '1' }), { find: 'note', unread: 'r-2', all: true })
  assert.deepEqual(parseJump({ cerca: '', tutte: '0' }), { find: undefined, unread: undefined })
})

test('a channel feed keeps its depth in the URL, between one and the page limit', () => {
  const channel = channelPath(INTERNAL, 'generale')
  assert.equal(pagedPath(channel, 2), `${channel}?pagine=2`)
  assert.equal(pagedPath(channel, 1), channel)
  assert.equal(pagedPath(channel), channel)
  assert.equal(parsePages({ pagine: '3' }), 3)
  assert.equal(parsePages({ pagine: ['4', '5'] }), 4)
  assert.equal(parsePages({ pagine: '99' }), 10)
  for (const pagine of ['0', '-2', '2.5', 'tutte', undefined]) {
    assert.equal(parsePages({ pagine }), 1)
  }
  assert.deepEqual(parseJump({ pagine: '3', cerca: 'nota' }), { find: 'nota', unread: undefined, pages: 3 })
  assert.deepEqual(parseJump({ pagine: '1' }), { find: undefined, unread: undefined })
})

test('a project name survives the trip through its path', () => {
  for (const name of ['Piano Café & supporto', 'Q1 / Q2']) {
    const path = projectPath(INTERNAL, name)
    assert.equal(path.split('/').length, 5)
    assert.equal(decodeURIComponent(path.split('/').at(-1)), name)
  }
})

test('leaving a channel while schedules may still run lands home with a notice only that page reads', () => {
  const [path, query] = schedulesNoticePath(INTERNAL).split('?')
  assert.equal(path, '/spazi/interno/c/generale')
  assert.equal(hasSchedulesNotice(Object.fromEntries(new URLSearchParams(query))), true)
  assert.equal(hasSchedulesNotice({ avviso: 'altro' }), false)
  assert.equal(hasSchedulesNotice({}), false)
})
