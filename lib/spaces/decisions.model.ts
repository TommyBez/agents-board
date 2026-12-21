import type { Choice, DecisionStatus } from './decision-state'

interface Rules {
  readonly supersedesTheOpenDecision: boolean
  readonly answersOnlyInTime: boolean
  readonly answersOnlyToTheContact: boolean
  readonly matchesTheBlockedTask: boolean
  readonly confirmsTheAnswerStands: boolean
  readonly stopsOnRevision: boolean
  readonly identifiesTheReply: boolean
  readonly closesOnlyAnswered: boolean
  readonly boardRefusesToUnblockACanceledTask: boolean
}

const rules: Rules = {
  supersedesTheOpenDecision: true,
  answersOnlyInTime: true,
  answersOnlyToTheContact: true,
  matchesTheBlockedTask: true,
  confirmsTheAnswerStands: true,
  stopsOnRevision: true,
  identifiesTheReply: true,
  closesOnlyAnswered: true,
  boardRefusesToUnblockACanceledTask: true,
}

type Status = DecisionStatus | 'absent'
type Epoch = 1 | 2
type Text = 'original' | 'edited'
type Delivery = 'first' | 'second'
type Step = 'idle' | 'reading' | 'saving' | 'rereading' | 'unblocking' | 'closingRevision' | 'closingResumed'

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

let unblocked = false
let answeredWrongly = false
let reopened = false
let startedOnAFallenAnswer = false

const isOpen = (value: Status): boolean => value === 'preparing' || value === 'waiting' || value === 'answered'

const matches = (): boolean => task === 'blocked' && taskEpoch === 1 && taskText === decisionText

const go = (delivery: Delivery, step: Step): void => {
  steps = { ...steps, [delivery]: step }
}

const close = (closed: 'revision' | 'resumed' | 'superseded'): void => {
  if (status !== 'answered' && rules.closesOnlyAnswered) {
    return
  }
  reopened ||= status !== 'answered'
  status = closed
}

const withdrawDecisions = (): void => {
  if (isOpen(status)) {
    status = 'superseded'
    expired = false
  }
  if (isOpen(nextStatus)) {
    nextStatus = 'superseded'
  }
}

export const prepareDecision = (): void => {
  if (status !== 'absent' || task !== 'claimed') {
    return
  }
  status = 'preparing'
  decisionText = taskText
}

export const prepareNextDecision = (root: 'current' | 'readBeforeBlocking'): void => {
  const claimed = task === 'claimed' || (root === 'readBeforeBlocking' && task === 'blocked' && taskText === 'original')
  const mayReplace = task === 'blocked' && status !== 'answered' && status !== 'resumed'
  if (status === 'absent' || nextStatus !== 'absent' || !(claimed || mayReplace)) {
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

const postReply = (delivery: Delivery): void => {
  if (replies === 0) {
    replies = 1
  } else if (!rules.identifiesTheReply) {
    replies = 2
  }
  go(delivery, 'saving')
}

export const readTaskAndReply = (delivery: Delivery): void => {
  if (steps[delivery] !== 'reading') {
    return
  }
  if (matches() || !rules.matchesTheBlockedTask) {
    postReply(delivery)
    return
  }
  const movedOn = (task === 'ready' || task === 'claimed') && taskText === decisionText && choice !== 'revise'
  if (movedOn && receipt) {
    go(delivery, 'closingResumed')
    return
  }
  close('superseded')
  go(delivery, 'idle')
}

export const saveReceipt = (delivery: Delivery): void => {
  if (steps[delivery] !== 'saving') {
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
    close('superseded')
    go(delivery, 'idle')
    return
  }
  const stands = status === 'answered' && contact
  if (!stands && rules.confirmsTheAnswerStands) {
    go(delivery, 'idle')
    return
  }
  startedOnAFallenAnswer ||= !stands || !matches()
  go(delivery, 'unblocking')
}

export const resumeTask = (delivery: Delivery): void => {
  if (steps[delivery] !== 'unblocking') {
    return
  }
  if (task === 'canceled' && rules.boardRefusesToUnblockACanceledTask) {
    go(delivery, 'idle')
    return
  }
  if (task === 'blocked') {
    unblocked = true
    task = 'ready'
  }
  go(delivery, 'closingResumed')
}

export const finishDelivery = (delivery: Delivery): void => {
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

export const editTask = (): void => {
  if (task !== 'canceled') {
    taskText = 'edited'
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
  if (task === 'canceled') {
    withdrawDecisions()
  }
}

export const replaceContact = (): void => {
  if (contact) {
    contact = false
    withdrawDecisions()
  }
}

export const suspendContact = (): void => {
  contact = false
}

const resuming = (): boolean => task === 'blocked' && (steps.first === 'unblocking' || steps.second === 'unblocking')

export const keepsOneOpenDecision = (): boolean => !(isOpen(status) && isOpen(nextStatus))
export const neverAcceptsALateOrForeignAnswer = (): boolean => !answeredWrongly
export const neverResumesOnRevision = (): boolean => !resuming() || choice !== 'revise'
export const neverReopensADecision = (): boolean => !reopened
export const postsTheReplyOnce = (): boolean => replies <= 1
export const recordsAsResumedOnlyAnUnblockedTask = (): boolean => status !== 'resumed' || unblocked
export const startsResumingOnlyWhileTheAnswerStands = (): boolean => !startedOnAFallenAnswer

export const unblocksOnlyTheAnsweredTask = (): boolean => !resuming() || matches()
export const unblocksOnlyWhileTheAnswerStands = (): boolean => !resuming() || status === 'answered'
export const unblocksOnlyForAnActiveContact = (): boolean => !resuming() || contact

export const isNeverResumed = (): boolean => status !== 'resumed'
export const neverAsksAgain = (): boolean => nextStatus !== 'waiting'
