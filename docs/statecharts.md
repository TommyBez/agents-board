# Statecharts

What a person sees while the two protocols with the most states run. The names in the boxes are the labels of the interface. The rules behind them are checked by the models and the tests listed under each diagram.

## A client request and its decision

Labels come from `requestState` in [lib/spaces/request-state.ts](../lib/spaces/request-state.ts).

```mermaid
stateDiagram-v2
    state "Messaggio" as message
    state "Da prendere" as ready
    state "In lavorazione" as claimed
    state "Consegnata" as delivered
    state "Fallito" as failed
    state "Annullato" as canceled
    state "Da rivedere" as review
    state "Modifiche richieste" as revision
    state "Ripresa in attesa" as answered
    state "Serve una decisione" as asked {
        state "Decidi tu (chi decide)" as decides
        state "Attende decisione (tutti gli altri)" as waits
    }

    [*] --> message: messaggio nello spazio
    message --> ready: Trasforma in incarico
    ready --> claimed: un agente o una persona lo prende
    claimed --> ready: lo lascia o la prenotazione scade
    claimed --> delivered: consegna
    claimed --> failed: si arrende
    claimed --> asked: Chiedi una decisione
    asked --> answered: Confermo la proposta, Procedi con limiti
    asked --> revision: Chiedi modifiche
    asked --> review: scade, manca o cambia il referente
    revision --> asked: nuova proposta
    review --> asked: nuova proposta
    answered --> ready: risposta pubblicata e incarico sbloccato
    answered --> review: l’incarico è cambiato prima dello sblocco
    ready --> canceled: annullata
    claimed --> canceled: annullata
    asked --> canceled: annullata
    delivered --> [*]
    failed --> [*]
    canceled --> [*]
```

- `Ripresa in attesa` lasts an instant when Board answers. It stays when the delivery failed, and the person who decided can retry it: the reply is posted once.
- Editing the text of a request does not change its label: the answer is refused and a new proposal is needed.
- Only one question for each request is open. A new proposal closes the previous one.
- The answer, the account of the person who gave it and the space stay locked in PostgreSQL while Board unblocks the task. A new contact, a suspension or a withdrawal waits, and takes effect after the task has resumed.
- A change made on Board between the last reading and the unblock, such as an edit of the text, is not seen: PostgreSQL cannot lock it. The model keeps a test that shows it.

Checked by [decisions.model.ts](../lib/spaces/decisions.model.ts) in every reachable state and by [decisions.property.test.mjs](../lib/spaces/decisions.property.test.mjs) on the real code.

## A task given to `@dev` and its publication

Task labels come from [lib/tasks/state.ts](../lib/tasks/state.ts), publication labels from the [review page](../app/admin/publications/%5Bid%5D/page.tsx).

```mermaid
stateDiagram-v2
    state "Da fare, assegnato a @dev" as assigned
    state "In corso, con 👀 mentre pensa" as working
    state "Bloccato, attende una risposta nel thread" as blocked
    state "Fatto" as done
    state "Fallito, con il codice dev-…" as failed
    state "Annullato o riassegnato" as withdrawn

    [*] --> assigned: l’amministratore assegna il task
    assigned --> assigned: la consegna fallisce, fino a 3 tentativi
    assigned --> working: Dev prende il task
    working --> blocked: chiede un’approvazione o si ferma
    blocked --> working: l’amministratore risponde
    working --> done: chiude il task
    working --> failed: il turno fallisce
    failed --> assigned: Riprova con Dev
    assigned --> withdrawn
    working --> withdrawn
    blocked --> withdrawn
    done --> [*]
    withdrawn --> [*]
```

```mermaid
stateDiagram-v2
    state "In attesa di approvazione" as pending
    state "Pubblicazione in corso" as publishing
    state "Pubblicata" as published
    state "Decaduta" as invalidated

    [*] --> pending: prepare_pull_request salva i file
    pending --> publishing: approvata, e il task è ancora di Dev
    pending --> invalidated: task annullato o riassegnato
    publishing --> published: la pull request esiste
    published --> [*]
    invalidated --> [*]
```

- `Pubblicazione in corso` is taken by one attempt, before the branch exists. A withdrawal is too late once Dev has read the task for the last time, unless the snapshot is invalidated before it is claimed: the draft pull request opens.
- If the process stops there, the outcome is unknown. The next attempt looks the pull request up: when it exists the publication becomes `Pubblicata`, otherwise it stays as it is and Dev names the branch to check on GitHub. It is never published twice.
- If Board's answer to a claim arrives after the five-minute lease, the claim is not stored. The delivery tries again at the epoch that the claim used, unless the task has been given to Dev again at that epoch: then the earlier assignment is refused, while a reply is still delivered.
- A task whose lease has lapsed counts as `Da fare` at once, for the interface and for a new delivery of the task, even if Board has not freed it yet.
- Two replies to a blocked task resume it once. The second one joins the turn that the first one started, and waits while Dev is still taking the task.

Checked by [publication.model.ts](../lib/dev-agent/publication.model.ts) in every reachable state and by [lifecycle.property.test.mjs](../lib/dev-agent/lifecycle.property.test.mjs) on the real code.
