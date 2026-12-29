import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import { check, parseConfig, parseModule } from 'tla'

import { CHOICES, CLOSED_DECISIONS, OPEN_DECISIONS } from './decision-state.ts'

const [model, settings] = await Promise.all(
  ['decisions.tla', 'decisions.cfg'].map(async (file) => await readFile(new URL(file, import.meta.url), 'utf-8'))
)
const source = parseModule(model)
const config = parseConfig(settings)
const domain = (name) =>
  config.constants
    .find((item) => item.name === name)
    .value.elements.map((item) => item.value)
    .toSorted()

const explore = async (options) => {
  const output = []
  const result = await check({
    source,
    config: options,
    isFingerprintDistanceSkipped: true,
    onPrint: (line) => {
      output.push(line)
    },
  })
  return { ...result, output: output.join('\n') }
}

const violation = async (invariant, disabled = '') => {
  const constants = config.constants.map((entry) =>
    entry.name === 'disabled' ? { ...entry, value: { kind: 'String', value: disabled } } : entry
  )
  const { status, violation: failure, output } = await explore({ ...config, constants, invariants: [invariant] })
  assert.equal(status, 'invariant-violation', output)
  assert.equal(failure.name, invariant)
  return failure.trace.slice(1).map(({ label }) => label.replace(/ line \d.*$/u, ''))
}

const SAFETY = [
  'knownStatuses',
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
  assert.deepEqual(domain('openStatuses'), OPEN_DECISIONS.toSorted())
  assert.deepEqual(domain('closedStatuses'), CLOSED_DECISIONS.toSorted())
  assert.deepEqual(
    domain('answers'),
    Object.keys(CHOICES)
      .filter((choice) => choice !== 'limit')
      .toSorted()
  )
  assert.deepEqual(config.invariants, SAFETY)
  const { status, output, distinctStates, queuedStates } = await explore(config)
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

test('the checker notices every guard that is taken away', async () => {
  await violation('keepsOneOpenDecision', 'supersedesTheOpenDecision')
  await violation('neverAcceptsALateOrForeignAnswer', 'answersOnlyInTime')
  await violation('neverAcceptsALateOrForeignAnswer', 'answersOnlyToTheContact')
  await violation('neverResumesOnRevision', 'stopsOnRevision')
  await violation('neverReopensADecision', 'closesOnlyAnswered')
  await violation('neverReopensADecision', 'withdrawalWaitsForTheAnswer')
  await violation('resumesOnlyByAnswerOrWithdrawal', 'refusesOtherUnblocks')
  await violation('keepsTheProposalWhileItIsValued', 'freezesTheProposal')
  await violation('postsTheReplyOnce', 'identifiesTheReply')
  await violation('recordsAsResumedOnlyAnUnblockedTask', 'boardRefusesACanceledTask')
  await violation('neverForgetsThatItUnblockedTheTask', 'recognizesAResumedTask')
  await violation('startsResumingOnlyTheAnsweredTask', 'matchesTheBlockedTask')
  await violation('unblocksOnlyWhileTheAnswerStands', 'confirmsTheAnswerStands')
  await violation('unblocksOnlyForAnActiveContact', 'confirmsTheAnswerStands')
  await violation('unblocksOnlyWhileTheAnswerStands', 'locksTheAnswer')
  await violation('unblocksOnlyForAnActiveContact', 'locksTheAnswer')
})
