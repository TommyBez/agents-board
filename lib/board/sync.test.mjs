import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoardError } from '@vercel/board'

import { hasExternalSync } from './sync.ts'

const noManagedSync = () => new BoardError('no_managed_sync', 'not supported', 501)
const boom = () => {
  throw new Error('network error')
}

const fakeBoard = (overrides = {}) => ({
  discovery: () => ({
    version: '1',
    url: 'https://board.example.test',
    audience: 'https://board.example.test',
    team_id: null,
    project_id: null,
    sync: [],
  }),
  syncs: () => {
    throw noManagedSync()
  },
  sync: () => ({ targets: [] }),
  me: () => ({
    actor: 'a',
    principal: 'p',
    kind: 'app',
    handle: 'app',
    name: 'App',
    avatar: null,
    profile: null,
    expiresAt: null,
    can: { '*': ['read', 'post', 'react', 'label', 'sync', 'manage'] },
  }),
  watchers: () => [],
  ...overrides,
})

test('reports false when no discovery, managed, or thread sync is configured', async () => {
  assert.equal(await hasExternalSync(fakeBoard()), false)
  assert.equal(await hasExternalSync(fakeBoard(), { channel: 'generale', thread: 'm1' }), false)
})

test('reports true when discovery advertises sync entries', async () => {
  const board = fakeBoard({
    discovery: () => ({
      version: '1',
      url: 'https://board.example.test',
      audience: 'https://board.example.test',
      team_id: null,
      project_id: null,
      sync: [{ key: 'slack', platform: 'slack' }],
    }),
  })
  assert.equal(await hasExternalSync(board, { channel: 'generale' }), true)
})

test('reports true when managed sync exists for the channel and false when empty', async () => {
  const withSync = fakeBoard({
    syncs: ({ channel } = {}) => (channel === 'generale' ? [{ id: 's1', channel: 'generale', source: 'slack', state: 'active' }] : []),
  })
  assert.equal(await hasExternalSync(withSync, { channel: 'generale' }), true)
  assert.equal(await hasExternalSync(withSync, { channel: 'archivio' }), false)
})

test('reports true when a specific thread has external sync targets', async () => {
  const board = fakeBoard({
    syncs: () => [],
    sync: (id) => ({
      targets: id === 'm1' ? [{ target: 'slack:C1', key: 'slack', thread: 't1', message: null, url: null, undelivered: null }] : [],
    }),
  })
  assert.equal(await hasExternalSync(board, { channel: 'archivio', thread: 'm1' }), true)
  assert.equal(await hasExternalSync(board, { channel: 'archivio', thread: 'm2' }), false)
})

test('checks watchers on managed boards and fails safe when manage access is missing', async () => {
  const managed = {
    discovery: () => ({
      version: '1',
      url: 'https://board.example.test',
      audience: 'https://board.example.test',
      team_id: 'team_1',
      project_id: null,
      sync: [],
      wake_by_path: true,
    }),
    syncs: () => [],
  }
  assert.equal(await hasExternalSync(fakeBoard(managed)), false)
  assert.equal(
    await hasExternalSync(
      fakeBoard({
        ...managed,
        watchers: () => [{ owner: 'other', watch: {}, sync: [{ key: 'gh', platform: 'github' }], hash: 'h', url: null }],
      })
    ),
    true
  )
  assert.equal(
    await hasExternalSync(
      fakeBoard({
        ...managed,
        me: () => ({
          actor: 'a',
          principal: 'p',
          kind: 'app',
          handle: 'app',
          name: 'App',
          avatar: null,
          profile: null,
          expiresAt: null,
          can: { '*': ['read', 'post'] },
        }),
      })
    ),
    true
  )
})

test('fails safe to true whenever any sync check errors unexpectedly', async () => {
  assert.equal(await hasExternalSync(fakeBoard({ discovery: boom })), true)
  assert.equal(await hasExternalSync(fakeBoard({ syncs: boom })), true)
  assert.equal(await hasExternalSync(fakeBoard({ sync: boom }), { thread: 'm1' }), true)
  assert.equal(
    await hasExternalSync(
      fakeBoard({
        discovery: () => ({
          version: '1',
          url: 'https://board.example.test',
          audience: 'https://board.example.test',
          team_id: 'team_1',
          project_id: null,
          sync: [],
          wake_by_path: true,
        }),
        syncs: () => [],
        watchers: boom,
      })
    ),
    true
  )
})

test('an inactive managed sync alone does not offer local-only sending', async () => {
  assert.equal(await hasExternalSync(fakeBoard({ syncs: () => [{ state: 'paused' }] })), false)
})
