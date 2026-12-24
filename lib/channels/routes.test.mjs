import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import {
  channelTasksPath,
  hasSchedulesNotice,
  pagedPath,
  parseJump,
  parsePages,
  personPath,
  projectPath,
  SCHEDULES_NOTICE_PATH,
  threadIn,
  threadPath,
} from './routes.ts'

test('a thread opens over its channel inside Interno and keeps the shared link in a space', () => {
  const space = 's-0123456789abcdef01234567'
  assert.equal(threadPath(INTERNAL, 'release-train', 'm-1'), '/c/release-train/conversazione/m-1')
  assert.equal(threadPath(space, 'generale', 'm-1'), `/spazi/${space}/conversazione/m-1`)
})

test('a thread link carries each jump as its own query key', () => {
  assert.equal(threadIn('/posta', 'm-1'), '/posta/conversazione/m-1')
  assert.equal(threadIn('/posta/da-leggere', 'm-1', { unread: 'r-2' }), '/posta/da-leggere/conversazione/m-1?da-leggere=r-2')
  assert.equal(threadIn('/c/generale', 'm-1', { find: 'note di rilascio' }), '/c/generale/conversazione/m-1?cerca=note+di+rilascio')
  assert.equal(threadIn('/lavoro', 'm-1', { all: true }), '/lavoro/conversazione/m-1?tutte=1')
  assert.equal(threadIn('/c/generale', 'm-1', { pages: 3 }), '/c/generale/conversazione/m-1?pagine=3')
  assert.equal(threadIn('/c/generale', 'm-1', { pages: 1 }), '/c/generale/conversazione/m-1')
})

test('a channel feed keeps its depth in the URL, between one and the page limit', () => {
  assert.equal(pagedPath('/c/generale', 2), '/c/generale?pagine=2')
  assert.equal(pagedPath('/c/generale', 1), '/c/generale')
  assert.equal(pagedPath('/c/generale'), '/c/generale')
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
    assert.equal(path.split('/').length, 3)
    assert.equal(decodeURIComponent(path.split('/').at(-1)), name)
  }
  assert.equal(projectPath(INTERNAL, 'Rilascio'), '/progetti/Rilascio')
  assert.equal(projectPath('s-0123456789abcdef01234567', 'Rilascio'), '/spazi/s-0123456789abcdef01234567?progetto=Rilascio')
})

test('people, task tabs and jump queries have their own paths', () => {
  assert.equal(personPath('giulia'), '/persone/giulia')
  assert.equal(channelTasksPath('generale'), '/c/generale/task')
  assert.deepEqual(parseJump({ cerca: 'note', 'da-leggere': ['r-2', 'r-3'], tutte: '1' }), { find: 'note', unread: 'r-2', all: true })
  assert.deepEqual(parseJump({ cerca: '', tutte: '0' }), { find: undefined, unread: undefined })
})

test('leaving a channel while schedules may still run lands home with a notice only that page reads', () => {
  const [path, query] = SCHEDULES_NOTICE_PATH.split('?')
  assert.equal(path, '/c/generale')
  assert.equal(hasSchedulesNotice(Object.fromEntries(new URLSearchParams(query))), true)
  assert.equal(hasSchedulesNotice({ avviso: 'altro' }), false)
  assert.equal(hasSchedulesNotice({}), false)
})
