import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  coversChannel,
  effectiveThreadNotification,
  JUMP_TO_LATEST_THRESHOLD,
  needsJumpToLatest,
  threadNotificationView,
} from './thread-notifications.ts'

test('coversChannel matches exact channels and subtree prefixes', () => {
  assert.equal(coversChannel('generale', 'generale'), true)
  assert.equal(coversChannel('generale', 'generale/abc'), false)
  assert.equal(coversChannel('generale/', 'generale/abc'), true)
  assert.equal(coversChannel('generale/', 'altro/abc'), false)
})

test('effectiveThreadNotification preserves local mute over inherited server state and yields to followed', () => {
  assert.equal(effectiveThreadNotification({ state: 'inherited', channelFollowed: true }, false), 'inherited')
  assert.equal(effectiveThreadNotification({ state: 'inherited', channelFollowed: true }, true), 'muted')
  assert.equal(effectiveThreadNotification({ state: 'followed', channelFollowed: true }, true), 'followed')
  assert.equal(effectiveThreadNotification({ state: 'muted', channelFollowed: false }, false), 'muted')
  assert.equal(effectiveThreadNotification({ state: 'inherited', channelFollowed: true }, false, 'muted'), 'muted')
  assert.equal(effectiveThreadNotification({ state: 'muted', channelFollowed: false }, false, 'followed'), 'followed')
})

test('threadNotificationView distinguishes followed, inherited and muted with non-redundant actions', () => {
  const followedInFollowedChannel = threadNotificationView('followed', true, 'generale')
  assert.equal(followedInFollowedChannel.status, 'Segui questa conversazione')
  assert.deepEqual(
    followedInFollowedChannel.choices.map((c) => c.action),
    ['unfollow']
  )
  assert.equal(followedInFollowedChannel.choices[0].title, 'Silenzia conversazione')

  const followedAlone = threadNotificationView('followed', false, 'archivio')
  assert.deepEqual(
    followedAlone.choices.map((c) => c.action),
    ['unfollow']
  )
  assert.equal(followedAlone.choices[0].title, 'Smetti di seguire')

  const inherited = threadNotificationView('inherited', true, 'generale')
  assert.equal(inherited.status, 'Notifiche dal canale #generale')
  assert.deepEqual(
    inherited.choices.map((c) => c.action),
    ['follow', 'unfollow']
  )

  const mutedInChannel = threadNotificationView('muted', true, 'generale')
  assert.equal(mutedInChannel.status, 'Conversazione silenziata')
  assert.deepEqual(
    mutedInChannel.choices.map((c) => c.action),
    ['follow']
  )

  const off = threadNotificationView('muted', false, 'archivio')
  assert.equal(off.status, 'Notifiche disattivate')
  assert.deepEqual(
    off.choices.map((c) => c.action),
    ['follow']
  )
})

test('needsJumpToLatest is true only when there are replies and content lies below the fold', () => {
  assert.equal(needsJumpToLatest({ scrollHeight: 800, scrollTop: 0, clientHeight: 400, replies: 0 }), false)
  assert.equal(needsJumpToLatest({ scrollHeight: 400, scrollTop: 0, clientHeight: 400, replies: 3 }), false)
  assert.equal(needsJumpToLatest({ scrollHeight: 400 + JUMP_TO_LATEST_THRESHOLD - 1, scrollTop: 0, clientHeight: 400, replies: 3 }), false)
  assert.equal(needsJumpToLatest({ scrollHeight: 400 + JUMP_TO_LATEST_THRESHOLD, scrollTop: 0, clientHeight: 400, replies: 3 }), true)
  assert.equal(needsJumpToLatest({ scrollHeight: 900, scrollTop: 450, clientHeight: 400, replies: 5 }), false)
  assert.equal(needsJumpToLatest({ scrollHeight: 900, scrollTop: 200, clientHeight: 400, replies: 5 }), true)
})
