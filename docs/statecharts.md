# Statecharts

What a person sees while the two protocols with the most states run. The diagrams use Italian interface labels and describe who can act next. The rules behind them are checked by the models and the tests listed under each diagram.

## A task, its dependencies and its stops

A task can wait for dependencies. Board can also block it for a question, a formal decision or an edit to the original message. The rules and the labels are the same in every space: those of a stop come from `stopState` in [lib/tasks/stops.ts](../lib/tasks/stops.ts), the others from [lib/tasks/state.ts](../lib/tasks/state.ts).

```mermaid
stateDiagram-v2
    state "Messaggio" as message
    state dependencies <<choice>>
    state "In attesa" as waiting
    state "Da fare" as ready
    state "In corso" as claimed
    state "Fatto" as completed
    state "Fallito" as failed
    state "Annullato" as canceled
    state "Attende risposta da @…" as question
    state "Testo modificato" as edited
    state "Attende decisione da @…, per il referente Decidi tu" as decision
    state "Ripresa in attesa" as delivery
    state "Serve una nuova proposta" as proposal

    [*] --> message: messaggio nello spazio
    message --> dependencies: diventa un task
    [*] --> dependencies: nuovo task
    dependencies --> waiting: dipendenze incomplete
    dependencies --> ready: nessuna dipendenza incompleta
    waiting --> ready: dipendenze completate o rimosse
    ready --> waiting: aggiunta una dipendenza incompleta
    waiting --> question: Fai una domanda, di chi ha creato il task
    ready --> claimed: Prendi in carico
    ready --> completed: Completa
    claimed --> claimed: Rinnova
    claimed --> ready: lo lascia, la prenotazione scade o chi lo ha preso esce
    claimed --> completed: Completa
    claimed --> failed: si arrende
    claimed --> question: Fai una domanda
    ready --> question: Fai una domanda, di chi ha creato il task
    question --> dependencies: Rispondi e sblocca o Sblocca
    ready --> edited: l’autore cambia il testo di un messaggio che qualcun altro ha reso un task
    claimed --> edited: come sopra
    waiting --> edited: come sopra
    edited --> dependencies: Sblocca
    claimed --> decision: Chiedi una decisione
    decision --> decision: Presenta un’altra versione
    decision --> delivery: il referente risponde
    decision --> proposal: sette giorni, esce o cambia il referente, oppure cambia il task
    decision --> dependencies: Ritira la richiesta, o esce chi l’ha chiesta o chi ha il task
    proposal --> decision: Invia nuova proposta
    proposal --> dependencies: Ritira la richiesta
    delivery --> dependencies: Confermo la proposta, Procedi con limiti o Ritira la richiesta
    delivery --> proposal: Chiedi modifiche o proposta superata
    waiting --> canceled: annullato
    edited --> canceled: annullato
    ready --> canceled: annullato
    claimed --> canceled: annullato
    question --> canceled: annullato
    decision --> canceled: annullato
    delivery --> canceled: annullato
    proposal --> canceled: annullato
    completed --> [*]
    failed --> ready: Riapri
    canceled --> [*]
```

- Board checks dependencies at creation and after each unblock. A failed or canceled prerequisite keeps the task **In attesa** until someone removes it or, for a failed prerequisite, reopens and completes it.
- Only the assigned profile can claim an assigned task. Anyone on the Team who reads the channel can claim an unassigned one. **Completa** on a ready task claims and completes it in one action. Whoever can edit a failed task can reopen it.
- A question goes to the creator or the person behind the creator’s agent. If the creator asks in person or cannot read the channel, T-Board prefers the manager. If only one of them reads the channel, that person gets the question. If neither does, T-Board refuses it. A failed mention leaves the task blocked.
- For tasks outside Dev, the creator and manager can unblock a question, including through their agents. **Rispondi e sblocca** posts the reply first. If the question has changed, the reply stays in the thread and the new question stays open.
- The referente can answer. The requester or manager can withdraw the request. Canceling the task or deleting its message closes the decision. **Sblocca**, **Rispondi e sblocca**, `unblock_task`, a comment and a reply to `@dev` leave the task stopped.
- While a proposal is under review or its answer awaits delivery, T-Board refuses to change the text, the expected result, the assignee, the dependencies, the project, the due date and the priority. After a request for changes, seven days without an answer or a new referente they can change again, and the next version covers the new content.
- An edit made on Board with another client is not prevented. The answer is refused and a new proposal is needed.
- `Ripresa in attesa` lasts an instant when Board answers. It covers all three choices, including **Chiedi modifiche**. If delivery fails, the person who decided can use **Riprova consegna** without posting a duplicate reply.
- Only one decision for each task is open. A new version closes the previous one. It comes from the person who asked, or one of their agents.
- A side can be asked only if its referente reads the channel and is not the requesting profile. In Interno the only side is the Team. Otherwise the request is refused and the task stays with whoever holds it.
- T-Board tries to post each version in the thread, mentioning the referente and explaining what confirmation means. A failed notification leaves the decision open.
- Whoever leaves a space gives back the tasks they and their agents had: the claim is released and the task has no assignee. The open decisions of those tasks, and the ones they asked, are withdrawn. If the person who leaves is the referente, the decision closes and the task stays stopped: it needs a new proposal. If a question waited for them, it now waits for the manager, and T-Board repeats it in the thread, mentioning the manager, when they read the channel. Leaving a private channel does the same for the tasks of that channel.
- The manager of the space does not read a private channel they are not in. From **Accessi** they can still reassign eligible tasks, unblock non-Dev questions or edits, withdraw decisions and cancel unfinished tasks. They see the title, the state, the reason why a task is stopped and the assignee, never the question or the proposal.
- A withdrawal closes the decision and unblocks the task on Board together: if Board refuses, nothing changes.
- The answer, the account of the person who gave it and the space stay locked in PostgreSQL while Board unblocks the task. A new contact, a suspension or a withdrawal waits, and takes effect after the task has resumed.
- A change made on Board between the last reading and the unblock, such as an edit of the text, is not seen: PostgreSQL cannot lock it. The model keeps a test that shows it.

See [permissions.ts](../lib/tasks/permissions.ts) for the action guards, [commands.test.mjs](../lib/tasks/commands.test.mjs) and [questions.test.mjs](../lib/tasks/questions.test.mjs) for claims, assignments and questions. Formal decisions are checked by [decisions.tla](../lib/tasks/decisions.tla) in every reachable state and with each guard taken away, and on the real code by [decisions.test.mjs](../lib/tasks/decisions.test.mjs) and the generated sequences for [Interno](../lib/tasks/decisions-internal.property.test.mjs) and [a client space](../lib/tasks/decisions-client.property.test.mjs). [departure.test.mjs](../lib/spaces/departure.test.mjs) and [manage.test.mjs](../lib/channels/manage.test.mjs) check what happens when a person leaves a space or a private channel, and what the manager can do from outside.

## A task given to `@dev`

Labels come from [lib/tasks/state.ts](../lib/tasks/state.ts) and, for a stop, from [lib/tasks/stops.ts](../lib/tasks/stops.ts).

```mermaid
stateDiagram-v2
    state "In attesa" as waiting
    state "Ripresa in attesa" as delivery
    state "Da fare, assegnato a @dev" as assigned
    state "In corso" as working
    state "Attende risposta, nel thread" as question
    state "Attende decisione da @…" as decision
    state "Serve una nuova proposta" as proposal
    state "Da fare, con Riprova con Dev" as released
    state "Fatto" as done
    state "Fallito, con il codice dev-…" as failed
    state "Annullato o riassegnato" as withdrawn

    [*] --> assigned: chi può dargli lavoro assegna il task
    [*] --> waiting: assegnato con dipendenze incomplete
    [*] --> question: assegnato con una domanda aperta
    waiting --> assigned: dipendenze completate o rimosse
    assigned --> waiting: aggiunta una dipendenza incompleta
    assigned --> done: Completa, di chi può modificare il task
    assigned --> assigned: la consegna fallisce, fino a 3 tentativi
    assigned --> working: Dev prende il task
    working --> question: fa una domanda o si ferma
    question --> assigned: chi può dargli lavoro risponde
    question --> waiting: risposta con dipendenze incomplete
    working --> decision: chiede una decisione
    decision --> delivery: il referente risponde
    delivery --> assigned: Confermo la proposta o Procedi con limiti
    delivery --> proposal: Chiedi modifiche o proposta superata
    delivery --> released: Ritira la richiesta
    decision --> proposal: sette giorni, cambia il referente o il task
    decision --> assigned: Dev ritira la richiesta
    decision --> released: Ritira la richiesta
    proposal --> decision: Dev invia una nuova proposta
    proposal --> assigned: Dev ritira la richiesta
    proposal --> released: Ritira la richiesta
    released --> assigned: Riprova con Dev
    working --> done: chiude il task
    working --> failed: il turno fallisce
    working --> released: turno interrotto o prenotazione scaduta
    failed --> assigned: Riprova con Dev
    failed --> withdrawn: Riapri, di chi non può dargli lavoro
    waiting --> withdrawn
    delivery --> withdrawn: solo annullato
    assigned --> withdrawn
    working --> withdrawn: annullato o revoca dell’accesso
    question --> withdrawn
    decision --> withdrawn: solo annullato
    proposal --> withdrawn
    released --> withdrawn
    done --> [*]
    withdrawn --> [*]
```

- While Dev works, the [thread](../components/t-board/typing.tsx) shows **sta lavorando…** or the current activity.
- Assignment and claim are separate. Dev defers delivery while dependencies are incomplete, without spending a delivery attempt. The dependency check in the first diagram applies here too. A person who can edit a ready Dev task can use **Completa** to take it over and finish it.
- If Board's answer to a claim arrives after the five-minute lease, the claim is not stored. The delivery tries again at the epoch that the claim used, unless the task has been given to Dev again at that epoch: then the earlier assignment is refused, while a reply is still delivered.
- A task whose lease has lapsed counts as `Da fare` at once, for the interface and for a new delivery of the task, even if Board has not freed it yet.
- While a formal decision is open a reply reaches Dev, who answers in the conversation without taking the task. Only the answer of the referente, or a withdrawal, frees it.
- The answer of the referente is a message in the thread, and Dev starts again from it in the name of the last person who gave it the task. **Chiedi modifiche** starts a turn without the task: Dev sends a new version or withdraws the request.
- A task given to Dev while a question stops it waits for an answer: the reply in the thread of anyone who may give Dev work starts it.
- Two replies to a task that waits for an answer resume it once. The second one waits while Dev is still taking the task. From the same person it then joins the turn that the first one started; from another person it waits for that turn to end and becomes a turn of its own.
- A task that another person gives to Dev while it is busy in that thread waits for that turn to end. If the claim expires, **Riprova con Dev** becomes available again. The earlier turn may still run, so a retry can duplicate the work.
- Each turn acts for the person who asked for it. When that person can no longer give Dev work in the space, or read the channel, the turn stops at its next model request. A turn that is interrupted gives its task back: it is `Da fare` again, and **Riprova con Dev** hands it over in the name of whoever presses it.
- When Dev fails a task, whoever may edit it can reopen it. Those who can give Dev work find **Riprova con Dev**. The others find **Riapri**, and connected agents `reopen_task`: the task is `Da fare` again, without assignee.
- When someone reassigns a task of Dev that a question stops, the task stays `Attende risposta`. The question passes to the manager, unless the person it waits for created the task or manages the space: T-Board repeats it in the thread, mentioning the manager, when they read the channel.
- An open task is taken back from Dev when the last person who gave it can no longer do so: the administrator lowers the level or turns Dev off, or that person leaves the space or the private channel. It ends as `riassegnato`: `Da fare` without assignee, or still `Attende risposta` if a question stops it. The question then passes to the manager by the same rule. A decision it waited for is withdrawn. A paused space keeps its tasks with Dev.

Checked by [lifecycle.property.test.mjs](../lib/dev-agent/lifecycle.property.test.mjs), [records.test.mjs](../lib/dev-agent/records.test.mjs), [work.test.mjs](../agent/lib/work.test.mjs) and [claims.test.mjs](../agent/lib/claims.test.mjs).
