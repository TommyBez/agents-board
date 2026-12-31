import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { spaceReturn } from '../spaces/routes.ts'
import { createPilot } from '../testing/spaces.mjs'
import { completeProfile, createMember, joinSpace, testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace()
const { nextStep } = await import('./entry.ts')
const { readAccount } = await import('./membership.ts')
const { changeStatus } = await import('../spaces/manage.ts')

const stepOf = async (userId, space) => {
  const { member } = await readAccount(userId)
  const step = await nextStep(member, { target: spaceReturn({ space }) })
  return { kind: step.kind, href: step.href, ...(step.space ? { space: step.space.name } : {}) }
}

test('whoever accepts an invitation arrives in that space, before and after the profile', async () => {
  const { path, space, studio } = await createPilot(db)
  const userId = await createMember(db, 'nadia', { internal: false, onboarded: false })
  const nowhere = { kind: 'enter', href: '/spaces' }
  assert.deepEqual(await stepOf(userId), nowhere)
  assert.deepEqual(await stepOf(userId, path), nowhere)

  await joinSpace(db, userId, space.id, 'team')
  const inAurora = { kind: 'onboarding', href: `/onboarding?space=${path}`, space: 'Aurora' }
  assert.deepEqual(await stepOf(userId), inAurora)
  assert.deepEqual(await stepOf(userId, INTERNAL), inAurora)

  await joinSpace(db, userId, INTERNAL, 'team')
  assert.deepEqual(await stepOf(userId, path), inAurora)
  assert.deepEqual(await stepOf(userId, INTERNAL), { kind: 'onboarding', href: '/onboarding?space=internal', space: 'Internal' })

  await completeProfile(db, userId, 'nadia')
  assert.deepEqual(await stepOf(userId, path), { kind: 'enter', href: `/spaces/${path}/c/general` })
  assert.deepEqual(await stepOf(userId, INTERNAL), { kind: 'enter', href: '/spaces/internal/c/general' })
  assert.deepEqual(await stepOf(userId), nowhere)

  await changeStatus(studio.userId, path, 'paused')
  assert.deepEqual(await stepOf(userId), { kind: 'enter', href: '/spaces/internal/c/general' })
})
