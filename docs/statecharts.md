# Statecharts

What a person sees while the two protocols with the most states run. The names in the boxes are the labels of the interface. The rules behind them are checked by the models and the tests listed under each diagram.

## A task and its two stops

A task stops for one reason at a time: a free question or a formal decision. The rules and the labels of a stop are the same in every space: the labels come from `stopState` in [lib/tasks/stops.ts](../lib/tasks/stops.ts). The other labels are those of a client space, from `requestState` in [lib/spaces/request-state.ts](../lib/spaces/request-state.ts): Interno calls the same states `Da fare`, `In corso` and `Fatto`.

```mermaid
stateDiagram-v2
    state "Messaggio" as message
    state "Da prendere" as ready
    state "In lavorazione" as claimed
    state "Consegnata" as delivered
    state "Fallito" as failed
    state "Annullato" as canceled
    state "Attende risposta da @…" as question
    state "Testo modificato" as edited
    state "Attende decisione da @…, per il referente Decidi tu" as decision
    state "Ripresa in attesa" as delivery
    state "Serve una nuova proposta" as proposal

    [*] --> message: messaggio nello spazio
    message --> ready: diventa un task
    ready --> claimed: un agente o una persona lo prende
    claimed --> ready: lo lascia, la prenotazione scade o chi lo ha preso esce
    claimed --> delivered: consegna
    claimed --> failed: si arrende
    claimed --> question: Fai una domanda
    ready --> question: Fai una domanda, di chi ha creato il task
    question --> ready: risposta o sblocco
    ready --> edited: l’autore cambia il testo di un messaggio che qualcun altro ha reso un task
    claimed --> edited: come sopra
    edited --> ready: sblocco
    claimed --> decision: Chiedi una decisione
    decision --> delivery: Confermo la proposta, Procedi con limiti
    decision --> proposal: Chiedi modifiche, sette giorni, esce o cambia il referente
    decision --> ready: Ritira la richiesta, o esce chi l’ha chiesta o chi ha il task
    proposal --> decision: Invia nuova proposta
    proposal --> ready: Ritira la richiesta
    delivery --> ready: risposta pubblicata e task sbloccato, o Ritira la richiesta
    delivery --> proposal: il task è cambiato prima dello sblocco
    ready --> canceled: annullato
    claimed --> canceled: annullato
    question --> canceled: annullato
    decision --> canceled: annullato
    delivery --> canceled: annullato
    proposal --> canceled: annullato
    delivered --> [*]
    failed --> [*]
    canceled --> [*]
```

- A question names one person: whoever created the task, or the person behind the agent that created it, and the space manager when that is who asks or when they do not read the channel. It is also a message that mentions them, so it reaches their inbox. Whoever created the task and the manager can both answer.
- A formal decision ends in four ways: the referente answers, the person who asked or the manager withdraws it, the task is canceled, or its message is deleted. **Sblocca**, **Rispondi e sblocca**, `unblock_task`, a comment and a reply to `@dev` leave the task stopped.
- While a proposal is evaluated T-Board refuses to change the text, the expected result, the assignee, the dependencies, the project, the due date and the priority. After a request for changes, seven days without an answer or a new referente they can change again, and the next version covers the new content.
- An edit made on Board with another client is not prevented. The answer is refused and a new proposal is needed.
- `Ripresa in attesa` lasts an instant when Board answers. It stays when the delivery failed, and the person who decided can retry it: the reply is posted once.
- Only one decision for each task is open. A new version closes the previous one. It comes from the person who asked, or one of their agents.
- A side can be asked only if it has a referente who reads the channel. In Interno the only side is the Team. Otherwise the request is refused and the task stays with whoever holds it.
- Every version is also a message that mentions the referente, with the question and what happens if they confirm.
- Whoever leaves a space gives back the tasks they and their agents had: the claim is released and the task has no assignee. The open decisions of those tasks, and the ones they asked, are withdrawn. If the person who leaves is the referente, the decision closes and the task stays stopped: it needs a new proposal. If a question waited for them, it now waits for the manager, and T-Board repeats it in the thread, mentioning the manager, when they read the channel. Leaving a private channel does the same for the tasks of that channel.
- The manager of the space does not read a private channel they are not in. From **Accessi** they can still reassign, unblock, withdraw and cancel its open tasks. They see the title, the state, the reason why a task is stopped and the assignee, never the question or the proposal.
- A withdrawal closes the decision and unblocks the task on Board together: if Board refuses, nothing changes.
- The answer, the account of the person who gave it and the space stay locked in PostgreSQL while Board unblocks the task. A new contact, a suspension or a withdrawal waits, and takes effect after the task has resumed.
- A change made on Board between the last reading and the unblock, such as an edit of the text, is not seen: PostgreSQL cannot lock it. The model keeps a test that shows it.

Checked by [decisions.model.ts](../lib/tasks/decisions.model.ts) in every reachable state and with each guard taken away, and on the real code by [decisions.property.test.mjs](../lib/tasks/decisions.property.test.mjs) and [decisions.test.mjs](../lib/tasks/decisions.test.mjs), in Interno and in a client space. [departure.test.mjs](../lib/spaces/departure.test.mjs) and [manage.test.mjs](../lib/channels/manage.test.mjs) check what happens when a person leaves a space or a private channel, and what the manager can do from outside.

## A task given to `@dev`

Labels come from [lib/tasks/state.ts](../lib/tasks/state.ts) and, for a stop, from [lib/tasks/stops.ts](../lib/tasks/stops.ts).

```mermaid
stateDiagram-v2
    state "Da fare, assegnato a @dev" as assigned
    state "In corso, con 👀 mentre pensa" as working
    state "Attende risposta, nel thread" as question
    state "Attende decisione da @…" as decision
    state "Serve una nuova proposta" as proposal
    state "Da fare, con Riprova con Dev" as released
    state "Fatto" as done
    state "Fallito, con il codice dev-…" as failed
    state "Annullato o riassegnato" as withdrawn

    [*] --> assigned: l’amministratore assegna il task
    assigned --> assigned: la consegna fallisce, fino a 3 tentativi
    assigned --> working: Dev prende il task
    working --> question: fa una domanda o si ferma
    question --> working: l’amministratore risponde
    working --> decision: chiede una decisione
    decision --> working: Confermo la proposta, Procedi con limiti
    decision --> proposal: Chiedi modifiche, sette giorni, cambia il referente
    decision --> assigned: Dev ritira la richiesta
    decision --> released: Ritira la richiesta
    proposal --> decision: Dev invia una nuova proposta
    proposal --> assigned: Dev ritira la richiesta
    proposal --> released: Ritira la richiesta
    released --> assigned: Riprova con Dev
    working --> done: chiude il task
    working --> failed: il turno fallisce
    failed --> assigned: Riprova con Dev
    assigned --> withdrawn
    working --> withdrawn
    question --> withdrawn
    decision --> withdrawn: solo annullato
    proposal --> withdrawn
    released --> withdrawn
    done --> [*]
    withdrawn --> [*]
```

- If Board's answer to a claim arrives after the five-minute lease, the claim is not stored. The delivery tries again at the epoch that the claim used, unless the task has been given to Dev again at that epoch: then the earlier assignment is refused, while a reply is still delivered.
- A task whose lease has lapsed counts as `Da fare` at once, for the interface and for a new delivery of the task, even if Board has not freed it yet.
- While a formal decision is open a reply reaches Dev, who answers in the conversation without taking the task. Only the answer of the referente, or a withdrawal, frees it.
- The answer of the referente is a message in the thread, and Dev starts again from it in the name of the last person who gave it the task. **Chiedi modifiche** starts a turn without the task: Dev sends a new version or withdraws the request.
- A task given to Dev while a question stops it waits for whoever gave it: their reply in the thread starts Dev.
- Two replies to a task that waits for an answer resume it once. The second one joins the turn that the first one started, and waits while Dev is still taking the task.

Checked by [lifecycle.property.test.mjs](../lib/dev-agent/lifecycle.property.test.mjs) on the real code.
