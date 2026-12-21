import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadModel } from '../testing/model.mjs'

const { invariants, notes, explore } = await loadModel(new URL('publication.model.ts', import.meta.url))

const SAFETY = [
  'publishesAtMostOnce',
  'opensAtMostOnePullRequest',
  'neverPublishesAfterInvalidation',
  'neverPassesAWithdrawnTask',
  'neverRevivesAnInvalidatedPublication',
  'neverLosesAPullRequest',
  'publishedMeansPullRequest',
]
const FALSE_ON_PURPOSE = [
  'isNeverPublished',
  'neverOpensAfterWithdrawal',
  'neverClaimsAfterWithdrawal',
  'neverStaysPublishingWithoutPullRequest',
]
const CURRENT_CODE = ['claimsBeforeWriting']

const violation = async (invariant, broken) => {
  const { status, violated, calls, output } = await explore([invariant], { broken })
  assert.equal(status, 'invariant-violation', output)
  assert.equal(violated, invariant)
  return calls
}

const holds = async (checked, broken) => {
  const { status, output, distinctStates, queuedStates } = await explore(checked, { broken })
  assert.equal(status, 'success', output)
  assert.equal(queuedStates, 0)
  return distinctStates
}

test('a claimed publication keeps every safety rule in every reachable state', async () => {
  assert.deepEqual(notes, [])
  assert.deepEqual(invariants, [...SAFETY, ...FALSE_ON_PURPOSE])
  assert.equal(await holds(SAFETY), 263)
})

test('the claimed protocol publishes, but a withdrawal after the task is read is too late until the snapshot is invalidated, and a crash leaves the outcome open', async () => {
  assert.deepEqual(await violation('isNeverPublished'), [
    'readPublication("first")',
    'readBoard("first")',
    'claimPublication("first")',
    'createBranch("first")',
    'openPullRequest("first")',
    'markPublished("first")',
  ])
  await violation('neverOpensAfterWithdrawal')
  assert.deepEqual(await violation('neverClaimsAfterWithdrawal'), [
    'readPublication("first")',
    'readBoard("first")',
    'withdrawOnBoard',
    'claimPublication("first")',
  ])
  assert.deepEqual(await violation('neverStaysPublishingWithoutPullRequest'), [
    'readPublication("first")',
    'readBoard("first")',
    'claimPublication("first")',
    'failOrCrash("first")',
  ])
})

test('without a claim two publishers both write to GitHub, and only its refusal of a duplicate branch prevents a second pull request', async () => {
  assert.deepEqual(await violation('publishesAtMostOnce', CURRENT_CODE), [
    'readPublication("first")',
    'readPublication("second")',
    'readBoard("first")',
    'readBoard("second")',
    'claimPublication("first")',
    'claimPublication("second")',
  ])
  await holds(['opensAtMostOnePullRequest'], CURRENT_CODE)
  const calls = await violation('opensAtMostOnePullRequest', [...CURRENT_CODE, 'githubRefusesDuplicateBranches'])
  assert.deepEqual(calls.slice(-2), ['openPullRequest("first")', 'openPullRequest("second")'])
  await holds(['opensAtMostOnePullRequest'], ['githubRefusesDuplicateBranches'])
})

test('without a claim a withdrawn publication is published, revived as published, and a crash forgets its pull request', async () => {
  assert.deepEqual(await violation('neverPublishesAfterInvalidation', CURRENT_CODE), [
    'readPublication("first")',
    'readBoard("first")',
    'withdrawOnBoard',
    'invalidatePublications',
    'claimPublication("first")',
  ])
  const revived = await violation('neverRevivesAnInvalidatedPublication', CURRENT_CODE)
  assert.deepEqual(revived.slice(-3), ['withdrawOnBoard', 'invalidatePublications', 'markPublished("first")'])
  const lost = await violation('neverLosesAPullRequest', CURRENT_CODE)
  assert.deepEqual(lost.slice(-2), ['openPullRequest("first")', 'failOrCrash("first")'])
})

test('the checker notices every guard of the claimed protocol that is taken away', async () => {
  await violation('publishesAtMostOnce', ['claimsOnlyPending'])
  await violation('neverPublishesAfterInvalidation', ['claimsOnlyPending'])
  await violation('neverPassesAWithdrawnTask', ['readsTheBoard'])
  await violation('publishedMeansPullRequest', ['recordsOnlyWhatItFinds'])
  await violation('publishesAtMostOnce', ['keepsAnUnknownOutcome'])
  await violation('neverLosesAPullRequest', ['keepsAnUnknownOutcome'])
})
