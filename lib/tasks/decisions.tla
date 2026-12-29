---- MODULE decisions ----
EXTENDS Naturals

CONSTANTS disabled, answers, openStatuses, closedStatuses
VARIABLE s

Init ==
  s = [task |-> "claimed", taskEpoch |-> 1, taskText |-> "original", contact |-> TRUE,
       status |-> "absent", decisionText |-> "original", choice |-> "none",
       expired |-> FALSE, receipt |-> FALSE, replies |-> 0,
       nextStatus |-> "absent", nextEpoch |-> 1, nextText |-> "original",
       steps |-> [first |-> "idle", second |-> "idle"],
       unblockedBy |-> "nobody", resumedOtherwise |-> FALSE, editedWhileValued |-> FALSE,
       answeredWrongly |-> FALSE, reopened |-> FALSE, startedOnAChangedTask |-> FALSE,
       forgotTheUnblock |-> FALSE]

guard(rule) == rule # disabled
isOpen(status) == status \in openStatuses
matches == s.task = "blocked" /\ s.taskEpoch = 1 /\ s.taskText = s.decisionText
isFrozen == s.task = "blocked" /\ ((isOpen(s.status) /\ ~s.expired) \/ isOpen(s.nextStatus))
locked == guard("locksTheAnswer") /\ \E d \in {"first", "second"} : s.steps[d] \in {"unblocking", "recording"}
movedOn == s.task \in {"ready", "claimed"} /\ s.taskText = s.decisionText /\ s.choice # "revise"

go(d, step) == [s EXCEPT !.steps[d] = step]

close(d, closed) ==
  IF s.status # "answered" /\ guard("closesOnlyAnswered") THEN go(d, "idle")
  ELSE [go(d, "idle") EXCEPT
          !.reopened = @ \/ s.status # "answered",
          !.forgotTheUnblock = @ \/ (closed = "superseded" /\ s.unblockedBy = "answer" /\ movedOn),
          !.status = closed]

closeDecisions(closed) ==
  [s EXCEPT !.status = IF isOpen(@) THEN closed ELSE @,
            !.expired = IF isOpen(s.status) THEN FALSE ELSE @,
            !.nextStatus = IF isOpen(@) THEN closed ELSE @]

prepareDecision ==
  /\ s.status = "absent" /\ s.task = "claimed" /\ s.contact
  /\ s' = [s EXCEPT !.status = "preparing", !.decisionText = s.taskText]

prepareNextDecision(root) ==
  LET claimed == s.task = "claimed" \/ (root = "readBeforeBlocking" /\ s.task = "blocked" /\ s.taskText = "original")
      mayReplace == ~claimed /\ s.task = "blocked" /\ s.status \notin {"answered", "resumed", "withdrawn"}
      supersede == isOpen(s.status) /\ guard("supersedesTheOpenDecision")
  IN /\ s.status # "absent" /\ s.nextStatus = "absent" /\ (claimed \/ mayReplace) /\ ~locked
     /\ s' = [s EXCEPT !.status = IF supersede THEN "superseded" ELSE @,
                       !.expired = IF supersede THEN FALSE ELSE @,
                       !.nextStatus = "preparing", !.nextEpoch = s.taskEpoch, !.nextText = s.taskText]

blockForDecision ==
  /\ s.status # "absent" /\ s.task = "claimed" /\ s.taskEpoch = 1 /\ s.taskText = s.decisionText
  /\ s' = [s EXCEPT !.task = "blocked"]

blockForNextDecision ==
  /\ s.nextStatus # "absent" /\ s.task = "claimed" /\ s.taskEpoch = s.nextEpoch /\ s.taskText = s.nextText
  /\ s' = [s EXCEPT !.task = "blocked"]

openDecision ==
  /\ s.status = "preparing" /\ matches
  /\ s' = [s EXCEPT !.status = "waiting"]

openNextDecision ==
  /\ s.nextStatus = "preparing" /\ s.task = "blocked" /\ s.taskText = s.nextText
  /\ s' = [s EXCEPT !.nextStatus = "waiting"]

expireDecision ==
  /\ s.status = "waiting"
  /\ s' = [s EXCEPT !.expired = TRUE]

answerDecision(answer) ==
  /\ s.status = "waiting" /\ matches
  /\ ~s.expired \/ ~guard("answersOnlyInTime")
  /\ s.contact \/ ~guard("answersOnlyToTheContact")
  /\ s' = [s EXCEPT !.answeredWrongly = @ \/ s.expired \/ ~s.contact,
                    !.status = "answered", !.choice = answer, !.expired = FALSE]

deliverDecision(d) ==
  /\ s.steps[d] = "idle" /\ s.status = "answered" /\ s.contact
  /\ d = "first" \/ s.steps.first # "idle"
  /\ s' = go(d, "reading")

closeMoved(d) ==
  IF movedOn /\ s.receipt /\ guard("recognizesAResumedTask") THEN go(d, "closingResumed")
  ELSE IF locked THEN s ELSE close(d, "superseded")

readTask(d) ==
  /\ s.steps[d] = "reading"
  /\ s' = IF matches \/ ~guard("matchesTheBlockedTask") THEN go(d, "replying") ELSE closeMoved(d)

postReply(d) ==
  /\ s.steps[d] = "replying"
  /\ s' = [go(d, "saving") EXCEPT !.replies = IF @ = 0 THEN 1 ELSE IF guard("identifiesTheReply") THEN @ ELSE 2]

saveReceipt(d) ==
  /\ s.steps[d] = "saving" /\ ~locked
  /\ s' = IF s.status # "answered" \/ ~s.contact THEN go(d, "idle")
          ELSE [go(d, IF s.choice = "revise" /\ guard("stopsOnRevision") THEN "closingRevision" ELSE "rereading")
                EXCEPT !.receipt = TRUE]

rereadTask(d) ==
  /\ s.steps[d] = "rereading"
  /\ s' = IF ~matches /\ guard("matchesTheBlockedTask") THEN closeMoved(d)
          ELSE [go(d, "confirming") EXCEPT !.startedOnAChangedTask = @ \/ ~matches]

confirmAnswer(d) ==
  /\ s.steps[d] = "confirming" /\ ~locked
  /\ s' = go(d, IF (s.status = "answered" /\ s.contact) \/ ~guard("confirmsTheAnswerStands") THEN "unblocking" ELSE "idle")

resumeTask(d) ==
  /\ s.steps[d] = "unblocking"
  /\ s' = IF s.task = "canceled" /\ guard("boardRefusesACanceledTask") THEN go(d, "idle")
          ELSE IF s.task = "blocked" THEN [go(d, "recording") EXCEPT !.unblockedBy = "answer", !.task = "ready"]
          ELSE go(d, "recording")

finishDelivery(d) ==
  /\ s.steps[d] = "recording" \/ (~locked /\ s.steps[d] \in {"closingRevision", "closingResumed"})
  /\ s' = IF s.steps[d] = "recording"
          THEN [go(d, "idle") EXCEPT !.reopened = @ \/ s.status # "answered", !.status = "resumed"]
          ELSE close(d, IF s.steps[d] = "closingRevision" THEN "revision" ELSE "resumed")

failOrCrash(d) == s' = go(d, "idle")

claimTask ==
  /\ s.task = "ready" /\ s.taskEpoch = 1
  /\ s' = [s EXCEPT !.task = "claimed", !.taskEpoch = 2]

editOnBoard ==
  /\ s.task # "canceled"
  /\ s' = [s EXCEPT !.taskText = "edited"]

editInTBoard ==
  /\ s.task # "canceled" /\ ~(isFrozen /\ guard("freezesTheProposal"))
  /\ s' = [s EXCEPT !.editedWhileValued = @ \/ isFrozen, !.taskText = "edited"]

unblockOtherwise ==
  /\ s.task = "blocked" /\ ~guard("refusesOtherUnblocks")
  /\ s' = [s EXCEPT !.resumedOtherwise = TRUE, !.task = "ready"]

mayWithdraw == s.task = "blocked" /\ ~(locked /\ guard("withdrawalWaitsForTheAnswer"))

loseWithdrawal ==
  /\ mayWithdraw /\ isOpen(s.status)
  /\ s' = [s EXCEPT !.unblockedBy = IF s.status = "answered" THEN "withdrawal" ELSE @,
                    !.task = "ready", !.expired = FALSE]

withdrawDecision ==
  /\ mayWithdraw
  /\ s' = [closeDecisions("withdrawn") EXCEPT !.task = "ready", !.choice = "none", !.receipt = FALSE, !.decisionText = "original"]

cancelTask ==
  /\ s.task # "canceled"
  /\ s' = [s EXCEPT !.task = "canceled", !.taskEpoch = 1, !.taskText = "original",
                    !.decisionText = "original", !.nextEpoch = 1, !.nextText = "original"]

followCanceledTask ==
  /\ s.task = "canceled" /\ ~locked
  /\ s' = closeDecisions("superseded")

replaceContact ==
  /\ s.contact /\ ~locked
  /\ s' = [closeDecisions("superseded") EXCEPT !.contact = FALSE]

suspendContact == s' = [s EXCEPT !.contact = @ /\ locked]

Next ==
  \/ prepareDecision
  \/ prepareNextDecision("current")
  \/ prepareNextDecision("readBeforeBlocking")
  \/ blockForDecision
  \/ blockForNextDecision
  \/ openDecision
  \/ openNextDecision
  \/ expireDecision
  \/ \E answer \in answers : answerDecision(answer)
  \/ \E d \in {"first", "second"} : deliverDecision(d)
  \/ \E d \in {"first", "second"} : readTask(d)
  \/ \E d \in {"first", "second"} : postReply(d)
  \/ \E d \in {"first", "second"} : saveReceipt(d)
  \/ \E d \in {"first", "second"} : rereadTask(d)
  \/ \E d \in {"first", "second"} : confirmAnswer(d)
  \/ \E d \in {"first", "second"} : resumeTask(d)
  \/ \E d \in {"first", "second"} : finishDelivery(d)
  \/ \E d \in {"first", "second"} : failOrCrash(d)
  \/ claimTask
  \/ editOnBoard
  \/ editInTBoard
  \/ unblockOtherwise
  \/ loseWithdrawal
  \/ withdrawDecision
  \/ cancelTask
  \/ followCanceledTask
  \/ replaceContact
  \/ suspendContact

resuming == s.task = "blocked" /\ \E d \in {"first", "second"} : s.steps[d] = "unblocking"

statuses == {"absent"} \cup openStatuses \cup closedStatuses
knownStatuses == s.status \in statuses /\ s.nextStatus \in statuses
keepsOneOpenDecision == ~(isOpen(s.status) /\ isOpen(s.nextStatus))
neverAcceptsALateOrForeignAnswer == ~s.answeredWrongly
neverResumesOnRevision == ~resuming \/ s.choice # "revise"
neverReopensADecision == ~s.reopened
postsTheReplyOnce == s.replies <= 1
recordsAsResumedOnlyAnUnblockedTask == s.status # "resumed" \/ s.unblockedBy # "nobody"
startsResumingOnlyTheAnsweredTask == ~s.startedOnAChangedTask
neverForgetsThatItUnblockedTheTask == ~s.forgotTheUnblock
unblocksOnlyWhileTheAnswerStands == ~resuming \/ s.status = "answered"
unblocksOnlyForAnActiveContact == ~resuming \/ s.contact
resumesOnlyByAnswerOrWithdrawal == ~s.resumedOtherwise
keepsTheProposalWhileItIsValued == ~s.editedWhileValued

unblocksOnlyTheAnsweredTask == ~resuming \/ matches

isNeverResumedByAnAnswer == s.status # "resumed" \/ s.unblockedBy # "answer"
isNeverWithdrawn == s.status # "withdrawn"
neverAsksAgain == s.nextStatus # "waiting"

====
