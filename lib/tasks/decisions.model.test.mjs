import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadModel } from '../testing/model.mjs'

const { invariants, notes, explore, violation } = await loadModel(new URL('decisions.model.ts', import.meta.url))

const SAFETY = [
  'keepsOneOpenDecision',
  'neverAcceptsALateOrForeignAnswer',
  'neverResumesOnRevision',
  'neverReopensADecision',
  'postsTheReplyOnce',
  'recordsAsResumedOnlyAnUnblockedTask',
  'startsResumingOnlyTheAnsweredTask',
  'neverForgetsThatItUnblockedTheTask',
  'unblocksOnlyWhileTheAnswerStands',
  'unblocksOnlyForAnActiveContact',
  'resumesOnlyByAnswerOrWithdrawal',
  'keepsTheProposalWhileItIsValued',
]
const FALSE_ON_PURPOSE = ['isNeverResumedByAnAnswer', 'isNeverWithdrawn', 'neverAsksAgain']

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
  'confirmAnswer("first")',
]

test('a decision keeps its safety rules in every reachable state', async () => {
  assert.deepEqual(notes, [])
  assert.deepEqual(invariants, [...SAFETY, 'unblocksOnlyTheAnsweredTask', ...FALSE_ON_PURPOSE])
  const { status, output, distinctStates, queuedStates } = await explore(SAFETY)
  assert.equal(status, 'success', output)
  assert.equal(distinctStates, 23_398)
  assert.equal(queuedStates, 0)
})

test('the model reaches a resumed task, a withdrawal and a replacement question', async () => {
  assert.deepEqual(await violation('isNeverResumedByAnAnswer'), [...DELIVERED, 'resumeTask("first")', 'finishDelivery("first")'])
  assert.deepEqual(await violation('isNeverWithdrawn'), ['prepareDecision', 'blockForDecision', 'withdrawDecision'])
  assert.deepEqual(await violation('neverAsksAgain'), [
    'prepareDecision',
    'prepareNextDecision("current")',
    'blockForDecision',
    'openNextDecision',
  ])
})

test('a change made on Board between the last reading and the unblock is not seen', async () => {
  const calls = await violation('unblocksOnlyTheAnsweredTask')
  assert.equal(calls.length, DELIVERED.length + 1)
  assert.ok(calls.some((call) => call === 'editOnBoard' || call === 'cancelTask'))
})
