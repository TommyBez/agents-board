import type { PublicationStatus } from '../db/schema'

interface Rules {
  readonly claimsBeforeWriting: boolean
  readonly claimsOnlyPending: boolean
  readonly readsTheBoard: boolean
  readonly recordsOnlyWhatItFinds: boolean
  readonly keepsAnUnknownOutcome: boolean
  readonly githubRefusesDuplicateBranches: boolean
}

const rules: Rules = {
  claimsBeforeWriting: true,
  claimsOnlyPending: true,
  readsTheBoard: true,
  recordsOnlyWhatItFinds: true,
  keepsAnUnknownOutcome: true,
  githubRefusesDuplicateBranches: true,
}

type Publisher = 'first' | 'second'
type Step = 'idle' | 'checking' | 'claiming' | 'branching' | 'opening' | 'recording' | 'lookingUp'
type Count = 0 | 1 | 2

let steps: Record<Publisher, Step> = { first: 'idle', second: 'idle' }
let status: PublicationStatus = 'pending'
let withdrawn = false
let branch = false
let pullRequests: Count = 0
let unansweredRequest = false
let publishes: Count = 0
let passedWithdrawnTask = false
let publishedAfterInvalidation = false
let revived = false
let openedAfterWithdrawal = false
let claimedAfterWithdrawal = false

const oneMore = (count: Count): Count => (count === 0 ? 1 : 2)

const go = (publisher: Publisher, step: Step): void => {
  steps = { ...steps, [publisher]: step }
}

const open = (): void => {
  pullRequests = oneMore(pullRequests)
  openedAfterWithdrawal ||= withdrawn
}

export const readPublication = (publisher: Publisher): void => {
  if (steps[publisher] !== 'idle') {
    return
  }
  if (status === 'pending') {
    go(publisher, 'checking')
  } else if (status === 'publishing') {
    go(publisher, 'lookingUp')
  }
}

export const readBoard = (publisher: Publisher): void => {
  if (steps[publisher] !== 'checking') {
    return
  }
  if (withdrawn && rules.readsTheBoard) {
    go(publisher, 'idle')
    return
  }
  passedWithdrawnTask ||= withdrawn
  go(publisher, 'claiming')
}

export const claimPublication = (publisher: Publisher): void => {
  if (steps[publisher] !== 'claiming') {
    return
  }
  if (rules.claimsBeforeWriting && rules.claimsOnlyPending && status !== 'pending') {
    go(publisher, 'idle')
    return
  }
  publishedAfterInvalidation ||= status === 'invalidated'
  claimedAfterWithdrawal ||= withdrawn
  if (rules.claimsBeforeWriting) {
    status = 'publishing'
  }
  publishes = oneMore(publishes)
  go(publisher, 'branching')
}

export const createBranch = (publisher: Publisher): void => {
  if (steps[publisher] !== 'branching') {
    return
  }
  if (branch && rules.githubRefusesDuplicateBranches) {
    go(publisher, 'idle')
    return
  }
  branch = true
  go(publisher, 'opening')
}

export const openPullRequest = (publisher: Publisher): void => {
  if (steps[publisher] !== 'opening') {
    return
  }
  open()
  go(publisher, 'recording')
}

export const markPublished = (publisher: Publisher): void => {
  if (steps[publisher] !== 'recording') {
    return
  }
  if (!rules.claimsBeforeWriting || status === 'publishing') {
    revived ||= status === 'invalidated'
    status = 'published'
  }
  go(publisher, 'idle')
}

export const lookUpPullRequest = (publisher: Publisher): void => {
  if (steps[publisher] !== 'lookingUp') {
    return
  }
  if (status === 'publishing' && (pullRequests > 0 || !rules.recordsOnlyWhatItFinds)) {
    status = 'published'
  } else if (status === 'publishing' && !rules.keepsAnUnknownOutcome) {
    status = 'pending'
  }
  go(publisher, 'idle')
}

export const failOrCrash = (publisher: Publisher): void => {
  unansweredRequest ||= steps[publisher] === 'opening'
  go(publisher, 'idle')
}

export const answerTooLate = (): void => {
  if (!unansweredRequest) {
    return
  }
  unansweredRequest = false
  open()
}

export const withdrawOnBoard = (): void => {
  withdrawn = true
}

export const invalidatePublications = (): void => {
  if (withdrawn && status === 'pending') {
    status = 'invalidated'
  }
}

export const publishesAtMostOnce = (): boolean => publishes <= 1
export const opensAtMostOnePullRequest = (): boolean => pullRequests <= 1
export const neverPublishesAfterInvalidation = (): boolean => !publishedAfterInvalidation
export const neverPassesAWithdrawnTask = (): boolean => !passedWithdrawnTask
export const neverRevivesAnInvalidatedPublication = (): boolean => !revived
export const neverLosesAPullRequest = (): boolean =>
  pullRequests === 0 || status === 'publishing' || status === 'published' || steps.first === 'recording' || steps.second === 'recording'
export const publishedMeansPullRequest = (): boolean => status !== 'published' || pullRequests > 0

export const isNeverPublished = (): boolean => status !== 'published'
export const neverOpensAfterWithdrawal = (): boolean => !openedAfterWithdrawal
export const neverClaimsAfterWithdrawal = (): boolean => !claimedAfterWithdrawal
export const neverStaysPublishingWithoutPullRequest = (): boolean =>
  status !== 'publishing' || pullRequests > 0 || steps.first !== 'idle' || steps.second !== 'idle'
