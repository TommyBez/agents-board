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

const stepOf = async (userId, spazio) => {
  const { member } = await readAccount(userId)
  const step = await nextStep(member, { target: spaceReturn({ spazio }) })
  return { kind: step.kind, href: step.href, ...(step.space ? { space: step.space.name } : {}) }
}

test('whoever accepts an invitation arrives in that space, before and after the profile', async () => {
  const { path, space, studio } = await createPilot(db)
  const userId = await createMember(db, 'nadia', { internal: false, onboarded: false })
  const nowhere = { kind: 'enter', href: '/spazi' }
  assert.deepEqual(await stepOf(userId), nowhere)
  assert.deepEqual(await stepOf(userId, path), nowhere)

  await joinSpace(db, userId, space.id, 'team')
  const inAurora = { kind: 'onboarding', href: `/onboarding?spazio=${path}`, space: 'Aurora' }
  assert.deepEqual(await stepOf(userId), inAurora)
  assert.deepEqual(await stepOf(userId, INTERNAL), inAurora)

  await joinSpace(db, userId, INTERNAL, 'team')
  assert.deepEqual(await stepOf(userId, path), inAurora)
  assert.deepEqual(await stepOf(userId, INTERNAL), { kind: 'onboarding', href: '/onboarding?spazio=interno', space: 'Interno' })

  await completeProfile(db, userId, 'nadia')
  assert.deepEqual(await stepOf(userId, path), { kind: 'enter', href: `/spazi/${path}/c/generale` })
  assert.deepEqual(await stepOf(userId, INTERNAL), { kind: 'enter', href: '/spazi/interno/c/generale' })
  assert.deepEqual(await stepOf(userId), nowhere)

  await changeStatus(studio.userId, path, 'paused')
  assert.deepEqual(await stepOf(userId), { kind: 'enter', href: '/spazi/interno/c/generale' })
})
