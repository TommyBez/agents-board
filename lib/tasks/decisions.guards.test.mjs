import { test } from 'node:test'

import { loadModel } from '../testing/model.mjs'

const { violation } = await loadModel(new URL('decisions.model.ts', import.meta.url))

test('the checker notices every guard that is taken away', async () => {
  await violation('keepsOneOpenDecision', ['supersedesTheOpenDecision'])
  await violation('neverAcceptsALateOrForeignAnswer', ['answersOnlyInTime'])
  await violation('neverAcceptsALateOrForeignAnswer', ['answersOnlyToTheContact'])
  await violation('neverResumesOnRevision', ['stopsOnRevision'])
  await violation('neverReopensADecision', ['closesOnlyAnswered'])
  await violation('neverReopensADecision', ['withdrawalWaitsForTheAnswer'])
  await violation('resumesOnlyByAnswerOrWithdrawal', ['refusesOtherUnblocks'])
  await violation('keepsTheProposalWhileItIsValued', ['freezesTheProposal'])
  await violation('postsTheReplyOnce', ['identifiesTheReply'])
  await violation('recordsAsResumedOnlyAnUnblockedTask', ['boardRefusesACanceledTask'])
  await violation('neverForgetsThatItUnblockedTheTask', ['recognizesAResumedTask'])
  await violation('startsResumingOnlyTheAnsweredTask', ['matchesTheBlockedTask'])
  await violation('unblocksOnlyWhileTheAnswerStands', ['confirmsTheAnswerStands'])
  await violation('unblocksOnlyForAnActiveContact', ['confirmsTheAnswerStands'])
  await violation('unblocksOnlyWhileTheAnswerStands', ['locksTheAnswer'])
  await violation('unblocksOnlyForAnActiveContact', ['locksTheAnswer'])
})
