import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadModel } from '../testing/model.mjs'

const { invariants, notes, explore } = await loadModel(new URL('decisions.model.ts', import.meta.url))

const SAFETY = [
  'keepsOneOpenDecision',
  'neverAcceptsALateOrForeignAnswer',
  'neverResumesOnRevision',
  'neverReopensADecision',
  'postsTheReplyOnce',
  'recordsAsResumedOnlyAnUnblockedTask',
  'startsResumingOnlyWhileTheAnswerStands',
  'neverForgetsThatItUnblockedTheTask',
]
const OPEN_WINDOW = ['unblocksOnlyTheAnsweredTask', 'unblocksOnlyWhileTheAnswerStands', 'unblocksOnlyForAnActiveContact']
const FALSE_ON_PURPOSE = ['isNeverResumed', 'neverAsksAgain']

const DELIVERED = [
  'prepareDecision',
  'blockForDecision',
  'openDecision',
  'answerDecision("accept")',
  'deliverDecision("first")',
  'readTask("first")',
  'postReply("first")',
  'saveReceipt("first")',
  'rereadTask("first")',
]

const violation = async (invariant, broken) => {
  const { status, violated, calls, output } = await explore([invariant], { broken })
  assert.equal(status, 'invariant-violation', output)
  assert.equal(violated, invariant)
  return calls
}

test('a decision keeps its safety rules in every reachable state', async () => {
  assert.deepEqual(notes, [])
  assert.deepEqual(invariants, [...SAFETY, ...OPEN_WINDOW, ...FALSE_ON_PURPOSE])
  const { status, output, distinctStates, queuedStates } = await explore(SAFETY)
  assert.equal(status, 'success', output)
  assert.equal(distinctStates, 7815)
  assert.equal(queuedStates, 0)
})

test('the model reaches a resumed task and a replacement question', async () => {
  assert.deepEqual(await violation('isNeverResumed'), [...DELIVERED, 'resumeTask("first")', 'finishDelivery("first")'])
  assert.deepEqual(await violation('neverAsksAgain'), [
    'prepareDecision',
    'prepareNextDecision("current")',
    'blockForDecision',
    'openNextDecision',
  ])
})

test('a change that lands between the last check and the unblock is not seen', async () => {
  await Array.fromAsync(OPEN_WINDOW, async (invariant) => {
    const calls = await violation(invariant)
    assert.deepEqual(calls.slice(0, -1), DELIVERED)
  })
})

test('the checker notices every guard that is taken away', async () => {
  await violation('keepsOneOpenDecision', ['supersedesTheOpenDecision'])
  await violation('neverAcceptsALateOrForeignAnswer', ['answersOnlyInTime'])
  await violation('neverAcceptsALateOrForeignAnswer', ['answersOnlyToTheContact'])
  await violation('neverResumesOnRevision', ['stopsOnRevision'])
  await violation('neverReopensADecision', ['closesOnlyAnswered'])
  await violation('postsTheReplyOnce', ['identifiesTheReply'])
  await violation('recordsAsResumedOnlyAnUnblockedTask', ['boardUnblocksOnlyABlockedTask'])
  await violation('neverForgetsThatItUnblockedTheTask', ['recognizesAResumedTask'])
  await violation('startsResumingOnlyWhileTheAnswerStands', ['matchesTheBlockedTask'])
  await violation('startsResumingOnlyWhileTheAnswerStands', ['confirmsTheAnswerStands'])
})
