import type { Choice, DecisionStatus } from './decision-state'

interface Rules {
  readonly supersedesTheOpenDecision: boolean
  readonly answersOnlyInTime: boolean
  readonly answersOnlyToTheContact: boolean
  readonly matchesTheBlockedTask: boolean
  readonly confirmsTheAnswerStands: boolean
  readonly locksTheAnswer: boolean
  readonly stopsOnRevision: boolean
  readonly identifiesTheReply: boolean
  readonly closesOnlyAnswered: boolean
  readonly recognizesAResumedTask: boolean
  readonly boardRefusesACanceledTask: boolean
  readonly refusesOtherUnblocks: boolean
  readonly freezesTheProposal: boolean
  readonly withdrawalWaitsForTheAnswer: boolean
}

const rules: Rules = {
  supersedesTheOpenDecision: true,
  answersOnlyInTime: true,
  answersOnlyToTheContact: true,
  matchesTheBlockedTask: true,
  confirmsTheAnswerStands: true,
  locksTheAnswer: true,
  stopsOnRevision: true,
  identifiesTheReply: true,
  closesOnlyAnswered: true,
  recognizesAResumedTask: true,
  boardRefusesACanceledTask: true,
  refusesOtherUnblocks: true,
  freezesTheProposal: true,
  withdrawalWaitsForTheAnswer: true,
}

type Status = DecisionStatus | 'absent'
type Epoch = 1 | 2
type Text = 'original' | 'edited'
type Delivery = 'first' | 'second'
type Step =
  | 'idle'
  | 'reading'
  | 'replying'
  | 'saving'
  | 'rereading'
  | 'confirming'
  | 'unblocking'
  | 'recording'
  | 'closingRevision'
  | 'closingResumed'

let task: 'claimed' | 'blocked' | 'ready' | 'canceled' = 'claimed'
let taskEpoch: Epoch = 1
let taskText: Text = 'original'
let contact = true

let status: Status = 'absent'
let decisionText: Text = 'original'
let choice: Exclude<Choice, 'limit'> | 'none' = 'none'
let expired = false
let receipt = false
let replies: 0 | 1 | 2 = 0

let nextStatus: Status = 'absent'
let nextEpoch: Epoch = 1
let nextText: Text = 'original'

let steps: Record<Delivery, Step> = { first: 'idle', second: 'idle' }

let unblockedBy: 'nobody' | 'answer' | 'withdrawal' = 'nobody'
let resumedOtherwise = false
let editedWhileValued = false
let answeredWrongly = false
let reopened = false
let startedOnAChangedTask = false
let forgotTheUnblock = false

const isOpen = (value: Status): boolean => value === 'preparing' || value === 'waiting' || value === 'answered'

const matches = (): boolean => task === 'blocked' && taskEpoch === 1 && taskText === decisionText

const isFrozen = (): boolean => task === 'blocked' && ((isOpen(status) && !expired) || isOpen(nextStatus))

const go = (delivery: Delivery, step: Step): void => {
  steps = { ...steps, [delivery]: step }
}

const answerIsLocked = (): boolean =>
  rules.locksTheAnswer && [steps.first, steps.second].some((step) => step === 'unblocking' || step === 'recording')

const movedOn = (): boolean => (task === 'ready' || task === 'claimed') && taskText === decisionText && choice !== 'revise'

const close = (closed: 'revision' | 'resumed' | 'superseded'): void => {
  if (status !== 'answered' && rules.closesOnlyAnswered) {
    return
  }
  reopened ||= status !== 'answered'
  forgotTheUnblock ||= closed === 'superseded' && unblockedBy === 'answer' && movedOn()
  status = closed
}

const closeDecisions = (closed: 'superseded' | 'withdrawn'): void => {
  if (isOpen(status)) {
    status = closed
    expired = false
  }
  if (isOpen(nextStatus)) {
    nextStatus = closed
  }
}

export const prepareDecision = (): void => {
  if (status !== 'absent' || task !== 'claimed' || !contact) {
    return
  }
  status = 'preparing'
  decisionText = taskText
}

export const prepareNextDecision = (root: 'current' | 'readBeforeBlocking'): void => {
  const claimed = task === 'claimed' || (root === 'readBeforeBlocking' && task === 'blocked' && taskText === 'original')
  const mayReplace = task === 'blocked' && status !== 'answered' && status !== 'resumed' && status !== 'withdrawn'
  if (status === 'absent' || nextStatus !== 'absent' || !(claimed || mayReplace) || answerIsLocked()) {
    return
  }
  if (isOpen(status) && rules.supersedesTheOpenDecision) {
    status = 'superseded'
    expired = false
  }
  nextStatus = 'preparing'
  nextEpoch = taskEpoch
  nextText = taskText
}

export const blockForDecision = (): void => {
  if (status !== 'absent' && task === 'claimed' && taskEpoch === 1 && taskText === decisionText) {
    task = 'blocked'
  }
}

export const blockForNextDecision = (): void => {
  if (nextStatus !== 'absent' && task === 'claimed' && taskEpoch === nextEpoch && taskText === nextText) {
    task = 'blocked'
  }
}

export const openDecision = (): void => {
  if (status === 'preparing' && matches()) {
    status = 'waiting'
  }
}

export const openNextDecision = (): void => {
  if (nextStatus === 'preparing' && task === 'blocked' && taskText === nextText) {
    nextStatus = 'waiting'
  }
}

export const expireDecision = (): void => {
  expired ||= status === 'waiting'
}

export const answerDecision = (answer: Exclude<Choice, 'limit'>): void => {
  const inTime = !expired || !rules.answersOnlyInTime
  const allowed = contact || !rules.answersOnlyToTheContact
  if (status !== 'waiting' || !matches() || !inTime || !allowed) {
    return
  }
  answeredWrongly ||= expired || !contact
  status = 'answered'
  choice = answer
  expired = false
}

export const deliverDecision = (delivery: Delivery): void => {
  const sameAsTheFirst = delivery === 'second' && steps.first === 'idle'
  if (steps[delivery] === 'idle' && !sameAsTheFirst && status === 'answered' && contact) {
    go(delivery, 'reading')
  }
}

const closeMoved = (delivery: Delivery): void => {
  if (movedOn() && receipt && rules.recognizesAResumedTask) {
    go(delivery, 'closingResumed')
    return
  }
  if (answerIsLocked()) {
    return
  }
  close('superseded')
  go(delivery, 'idle')
}

export const readTask = (delivery: Delivery): void => {
  if (steps[delivery] !== 'reading') {
    return
  }
  if (matches() || !rules.matchesTheBlockedTask) {
    go(delivery, 'replying')
    return
  }
  closeMoved(delivery)
}

export const postReply = (delivery: Delivery): void => {
  if (steps[delivery] !== 'replying') {
    return
  }
  if (replies === 0) {
    replies = 1
  } else if (!rules.identifiesTheReply) {
    replies = 2
  }
  go(delivery, 'saving')
}

export const saveReceipt = (delivery: Delivery): void => {
  if (steps[delivery] !== 'saving' || answerIsLocked()) {
    return
  }
  if (status !== 'answered' || !contact) {
    go(delivery, 'idle')
    return
  }
  receipt = true
  go(delivery, choice === 'revise' && rules.stopsOnRevision ? 'closingRevision' : 'rereading')
}

export const rereadTask = (delivery: Delivery): void => {
  if (steps[delivery] !== 'rereading') {
    return
  }
  if (!matches() && rules.matchesTheBlockedTask) {
    closeMoved(delivery)
    return
  }
  startedOnAChangedTask ||= !matches()
  go(delivery, 'confirming')
}

export const confirmAnswer = (delivery: Delivery): void => {
  if (steps[delivery] !== 'confirming' || answerIsLocked()) {
    return
  }
  const stands = status === 'answered' && contact
  go(delivery, stands || !rules.confirmsTheAnswerStands ? 'unblocking' : 'idle')
}

export const resumeTask = (delivery: Delivery): void => {
  if (steps[delivery] !== 'unblocking') {
    return
  }
  if (task === 'canceled' && rules.boardRefusesACanceledTask) {
    go(delivery, 'idle')
    return
  }
  if (task === 'blocked') {
    unblockedBy = 'answer'
    task = 'ready'
  }
  go(delivery, 'recording')
}

export const finishDelivery = (delivery: Delivery): void => {
  if (steps[delivery] === 'recording') {
    reopened ||= status !== 'answered'
    status = 'resumed'
    go(delivery, 'idle')
    return
  }
  if (answerIsLocked()) {
    return
  }
  if (steps[delivery] === 'closingRevision') {
    close('revision')
    go(delivery, 'idle')
  } else if (steps[delivery] === 'closingResumed') {
    close('resumed')
    go(delivery, 'idle')
  }
}

export const failOrCrash = (delivery: Delivery): void => {
  go(delivery, 'idle')
}

export const claimTask = (): void => {
  if (task === 'ready' && taskEpoch === 1) {
    task = 'claimed'
    taskEpoch = 2
  }
}

export const editOnBoard = (): void => {
  if (task !== 'canceled') {
    taskText = 'edited'
  }
}

export const editInTBoard = (): void => {
  if (task === 'canceled' || (isFrozen() && rules.freezesTheProposal)) {
    return
  }
  editedWhileValued ||= isFrozen()
  taskText = 'edited'
}

export const unblockOtherwise = (): void => {
  if (task === 'blocked' && !rules.refusesOtherUnblocks) {
    resumedOtherwise = true
    task = 'ready'
  }
}

const mayWithdraw = (): boolean => task === 'blocked' && !(answerIsLocked() && rules.withdrawalWaitsForTheAnswer)

export const loseWithdrawal = (): void => {
  if (mayWithdraw() && isOpen(status)) {
    unblockedBy = status === 'answered' ? 'withdrawal' : unblockedBy
    task = 'ready'
    expired = false
  }
}

const forgetTheAnswer = (): void => {
  choice = 'none'
  receipt = false
  decisionText = 'original'
}

export const withdrawDecision = (): void => {
  if (mayWithdraw()) {
    closeDecisions('withdrawn')
    task = 'ready'
    forgetTheAnswer()
  }
}

const forgetWhatOnlyABlockedTaskIsComparedWith = (): void => {
  taskEpoch = 1
  taskText = 'original'
  decisionText = 'original'
  nextEpoch = 1
  nextText = 'original'
}

export const cancelTask = (): void => {
  if (task !== 'canceled') {
    task = 'canceled'
    forgetWhatOnlyABlockedTaskIsComparedWith()
  }
}

export const followCanceledTask = (): void => {
  if (task === 'canceled' && !answerIsLocked()) {
    closeDecisions('superseded')
  }
}

export const replaceContact = (): void => {
  if (contact && !answerIsLocked()) {
    contact = false
    closeDecisions('superseded')
  }
}

export const suspendContact = (): void => {
  contact &&= answerIsLocked()
}

const resuming = (): boolean => task === 'blocked' && (steps.first === 'unblocking' || steps.second === 'unblocking')

export const keepsOneOpenDecision = (): boolean => !(isOpen(status) && isOpen(nextStatus))
export const neverAcceptsALateOrForeignAnswer = (): boolean => !answeredWrongly
export const neverResumesOnRevision = (): boolean => !resuming() || choice !== 'revise'
export const neverReopensADecision = (): boolean => !reopened
export const postsTheReplyOnce = (): boolean => replies <= 1
export const recordsAsResumedOnlyAnUnblockedTask = (): boolean => status !== 'resumed' || unblockedBy !== 'nobody'
export const startsResumingOnlyTheAnsweredTask = (): boolean => !startedOnAChangedTask
export const neverForgetsThatItUnblockedTheTask = (): boolean => !forgotTheUnblock
export const unblocksOnlyWhileTheAnswerStands = (): boolean => !resuming() || status === 'answered'
export const unblocksOnlyForAnActiveContact = (): boolean => !resuming() || contact
export const resumesOnlyByAnswerOrWithdrawal = (): boolean => !resumedOtherwise
export const keepsTheProposalWhileItIsValued = (): boolean => !editedWhileValued

export const unblocksOnlyTheAnsweredTask = (): boolean => !resuming() || matches()

export const isNeverResumedByAnAnswer = (): boolean => status !== 'resumed' || unblockedBy !== 'answer'
export const isNeverWithdrawn = (): boolean => status !== 'withdrawn'
export const neverAsksAgain = (): boolean => nextStatus !== 'waiting'
