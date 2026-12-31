# Statecharts

What a person sees while the two protocols with the most states run. The diagrams use the interface labels and describe who can act next. The rules behind them are checked by the models and the tests listed under each diagram.

## A task, its dependencies and its stops

A task can wait for dependencies. Board can also block it for a question, a formal decision or an edit to the original message. The rules and the labels are the same in every space: those of a stop come from `stopState` in [lib/tasks/stops.ts](../lib/tasks/stops.ts), the others from [lib/tasks/state.ts](../lib/tasks/state.ts).

```mermaid
stateDiagram-v2
    state "Message" as message
    state dependencies <<choice>>
    state "Waiting" as waiting
    state "To do" as ready
    state "In progress" as claimed
    state "Done" as completed
    state "Failed" as failed
    state "Cancelled" as canceled
    state "Waiting for an answer from @…" as question
    state "Text edited" as edited
    state "Waiting for a decision from @…, (the contact sees “You decide”)" as decision
    state "Resume pending" as delivery
    state "New proposal needed" as proposal

    [*] --> message: message in the space
    message --> dependencies: becomes a task
    [*] --> dependencies: new task
    dependencies --> waiting: incomplete dependencies
    dependencies --> ready: no incomplete dependency
    waiting --> ready: dependencies completed or removed
    ready --> waiting: incomplete dependency added
    waiting --> question: Ask a question, from the task creator
    ready --> claimed: Claim
    ready --> completed: Complete
    claimed --> claimed: Renew
    claimed --> ready: releases it, the claim expires or whoever holds it leaves
    claimed --> completed: Complete
    claimed --> failed: gives up
    claimed --> question: Ask a question
    ready --> question: Ask a question, from the task creator
    question --> dependencies: Reply and unblock or Unblock
    ready --> edited: the author edits the text of a message that someone else turned into a task
    claimed --> edited: as above
    waiting --> edited: as above
    edited --> dependencies: Unblock
    claimed --> decision: Ask for a decision
    decision --> decision: Submit another version
    decision --> delivery: the contact answers
    decision --> proposal: seven days, the contact leaves or changes, or the task changes
    decision --> dependencies: Withdraw request, or whoever asked or holds the task leaves
    proposal --> decision: Send new proposal
    proposal --> dependencies: Withdraw request
    delivery --> dependencies: Confirm the proposal, Proceed with limits or Withdraw request
    delivery --> proposal: Request changes or proposal superseded
    waiting --> canceled: cancelled
    edited --> canceled: cancelled
    ready --> canceled: cancelled
    claimed --> canceled: cancelled
    question --> canceled: cancelled
    decision --> canceled: cancelled
    delivery --> canceled: cancelled
    proposal --> canceled: cancelled
    completed --> [*]
    failed --> ready: Reopen
    canceled --> [*]
```

- Board checks dependencies at creation and after each unblock. A failed or canceled prerequisite keeps the task **Waiting** until someone removes it or, for a failed prerequisite, reopens and completes it.
- Only the assigned profile can claim an assigned task. Anyone on the Team who reads the channel can claim an unassigned one. **Complete** on a ready task claims and completes it in one action. Whoever can edit a failed task can reopen it.
- A question goes to the creator or the person behind the creator’s agent. If the creator asks in person or cannot read the channel, T-Board prefers the manager. If only one of them reads the channel, that person gets the question. If neither does, T-Board refuses it. A failed mention leaves the task blocked.
- For tasks outside Dev, the creator and manager can unblock a question, including through their agents. **Reply and unblock** posts the reply first. If the question has changed, the reply stays in the thread and the new question stays open.
- The contact can answer. The requester or manager can withdraw the request. Canceling the task or deleting its message closes the decision. **Unblock**, **Reply and unblock**, `unblock_task`, a comment and a reply to `@dev` leave the task stopped.
- While a proposal is under review or its answer awaits delivery, T-Board refuses to change the text, the expected result, the assignee, the dependencies, the project, the due date and the priority. After a request for changes, seven days without an answer or a new contact they can change again, and the next version covers the new content.
- An edit made on Board with another client is not prevented. The answer is refused and a new proposal is needed.
- `Resume pending` lasts an instant when Board answers. It covers all three choices, including **Request changes**. If delivery fails, the person who decided can use **Try delivery again** without posting a duplicate reply.
- Only one decision for each task is open. A new version closes the previous one. It comes from the person who asked, or one of their agents.
- A side can be asked only if its contact reads the channel and is not the requesting profile. In Internal the only side is the Team. Otherwise the request is refused and the task stays with whoever holds it.
- T-Board tries to post each version in the thread, mentioning the contact and explaining what confirmation means. A failed notification leaves the decision open.
- Whoever leaves a space gives back the tasks they and their agents had: the claim is released and the task has no assignee. The open decisions of those tasks, and the ones they asked, are withdrawn. If the person who leaves is the contact, the decision closes and the task stays stopped: it needs a new proposal. If a question waited for them, it now waits for the manager, and T-Board repeats it in the thread, mentioning the manager, when they read the channel. Leaving a private channel does the same for the tasks of that channel.
- The manager of the space does not read a private channel they are not in. From **Access** they can still reassign eligible tasks, unblock non-Dev questions or edits, withdraw decisions and cancel unfinished tasks. They see the title, the state, the reason why a task is stopped and the assignee, never the question or the proposal.
- A withdrawal closes the decision and unblocks the task on Board together: if Board refuses, nothing changes.
- The answer, the account of the person who gave it and the space stay locked in PostgreSQL while Board unblocks the task. A new contact, a suspension or a withdrawal waits, and takes effect after the task has resumed.
- A change made on Board between the last reading and the unblock, such as an edit of the text, is not seen: PostgreSQL cannot lock it. The model keeps a test that shows it.

See [permissions.ts](../lib/tasks/permissions.ts) for the action guards, [commands.test.mjs](../lib/tasks/commands.test.mjs) and [questions.test.mjs](../lib/tasks/questions.test.mjs) for claims, assignments and questions. Formal decisions are checked by [decisions.tla](../lib/tasks/decisions.tla) in every reachable state and with each guard taken away, and on the real code by [decisions.test.mjs](../lib/tasks/decisions.test.mjs) and the generated sequences for [Internal](../lib/tasks/decisions-internal.property.test.mjs) and [a client space](../lib/tasks/decisions-client.property.test.mjs). [departure.test.mjs](../lib/spaces/departure.test.mjs) and [manage.test.mjs](../lib/channels/manage.test.mjs) check what happens when a person leaves a space or a private channel, and what the manager can do from outside.

## A task given to `@dev`

Labels come from [lib/tasks/state.ts](../lib/tasks/state.ts) and, for a stop, from [lib/tasks/stops.ts](../lib/tasks/stops.ts).

```mermaid
stateDiagram-v2
    state "Waiting" as waiting
    state "Resume pending" as delivery
    state "To do, assigned to @dev" as assigned
    state "In progress" as working
    state "Waiting for an answer, in the thread" as question
    state "Waiting for a decision from @…" as decision
    state "New proposal needed" as proposal
    state "To do, with Try again with Dev" as released
    state "Done" as done
    state "Failed, with the code dev-…" as failed
    state "Cancelled or reassigned" as withdrawn

    [*] --> assigned: whoever can give it work assigns the task
    [*] --> waiting: assigned with incomplete dependencies
    [*] --> question: assigned with an open question
    waiting --> assigned: dependencies completed or removed
    assigned --> waiting: incomplete dependency added
    assigned --> done: Complete, by whoever can edit the task
    assigned --> assigned: delivery fails, up to 3 attempts
    assigned --> working: Dev claims the task
    working --> question: asks a question or stops
    question --> assigned: whoever can give it work answers
    question --> waiting: answer with incomplete dependencies
    working --> decision: asks for a decision
    decision --> delivery: the contact answers
    delivery --> assigned: Confirm the proposal or Proceed with limits
    delivery --> proposal: Request changes or proposal superseded
    delivery --> released: Withdraw request
    decision --> proposal: seven days, the contact or the task changes
    decision --> assigned: Dev withdraws the request
    decision --> released: Withdraw request
    proposal --> decision: Dev sends a new proposal
    proposal --> assigned: Dev withdraws the request
    proposal --> released: Withdraw request
    released --> assigned: Try again with Dev
    working --> done: closes the task
    working --> failed: the turn fails
    working --> released: turn interrupted or claim expired
    failed --> assigned: Try again with Dev
    failed --> withdrawn: Reopen, by whoever cannot give it work
    waiting --> withdrawn
    delivery --> withdrawn: only cancelled
    assigned --> withdrawn
    working --> withdrawn: cancelled or access revoked
    question --> withdrawn
    decision --> withdrawn: only cancelled
    proposal --> withdrawn
    released --> withdrawn
    done --> [*]
    withdrawn --> [*]
```

- While Dev works, the [thread](../components/t-board/typing.tsx) shows **is working…** or the current activity.
- Assignment and claim are separate. Dev defers delivery while dependencies are incomplete, without spending a delivery attempt. The dependency check in the first diagram applies here too. A person who can edit a ready Dev task can use **Complete** to take it over and finish it.
- If Board's answer to a claim arrives after the five-minute lease, the claim is not stored. The delivery tries again at the epoch that the claim used, unless the task has been given to Dev again at that epoch: then the earlier assignment is refused, while a reply is still delivered.
- A task whose lease has lapsed counts as `To do` at once, for the interface and for a new delivery of the task, even if Board has not freed it yet.
- While a formal decision is open a reply reaches Dev, who answers in the conversation without taking the task. Only the answer of the contact, or a withdrawal, frees it.
- The answer of the contact is a message in the thread, and Dev starts again from it in the name of the last person who gave it the task. **Request changes** starts a turn without the task: Dev sends a new version or withdraws the request.
- A task given to Dev while a question stops it waits for an answer: the reply in the thread of anyone who may give Dev work starts it.
- Two replies to a task that waits for an answer resume it once. The second one waits while Dev is still taking the task. From the same person it then joins the turn that the first one started; from another person it waits for that turn to end and becomes a turn of its own.
- A task that another person gives to Dev while it is busy in that thread waits for that turn to end. If the claim expires, **Try again with Dev** becomes available again. The earlier turn may still run, so a retry can duplicate the work.
- Each turn acts for the person who asked for it. When that person can no longer give Dev work in the space, or read the channel, the turn stops at its next model request. A turn that is interrupted gives its task back: it is `To do` again, and **Try again with Dev** hands it over in the name of whoever presses it.
- When Dev fails a task, whoever may edit it can reopen it. Those who can give Dev work find **Try again with Dev**. The others find **Reopen**, and connected agents `reopen_task`: the task is `To do` again, without assignee.
- When someone reassigns a task of Dev that a question stops, the task stays `Waiting for an answer`. The question passes to the manager, unless the person it waits for created the task or manages the space: T-Board repeats it in the thread, mentioning the manager, when they read the channel.
- An open task is taken back from Dev when the last person who gave it can no longer do so: the administrator lowers the level or turns Dev off, or that person leaves the space or the private channel. It ends as `reassigned`: `To do` without assignee, or still `Waiting for an answer` if a question stops it. The question then passes to the manager by the same rule. A decision it waited for is withdrawn. A paused space keeps its tasks with Dev.

Checked by [lifecycle.property.test.mjs](../lib/dev-agent/lifecycle.property.test.mjs), [records.test.mjs](../lib/dev-agent/records.test.mjs), [work.test.mjs](../agent/lib/work.test.mjs) and [claims.test.mjs](../agent/lib/claims.test.mjs).
