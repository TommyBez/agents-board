# Pilota locale di T-Board

Il pilota usa **due clienti fittizi, tre persone e quattro connessioni MCP**. Puoi provare la versione attuale degli spazi con Chromium, PostgreSQL, Vercel Board ed Emulate per Resend sul computer. Il [piano di prodotto](spazi-clienti.md) descrive il modello, realizzato in tutti e sei i suoi passi. Non servono chiavi di produzione, modelli o caselle reali.

## Avvio

Servono le [dipendenze del progetto](../README.md#requirements), Chromium e PostgreSQL. Chiudi eventuali altri `next dev` su questa copia del progetto. Installa Chromium una volta con `pnpm exec playwright-core install --only-shell chromium`, oppure imposta `CHROMIUM_PATH` sul tuo eseguibile.

```sh
pnpm pilot:local
```

Su macOS e Linux, se `initdb` e `pg_ctl` sono nel PATH, il comando crea un cluster temporaneo accessibile solo tramite socket Unix privato. In alternativa usa `TEST_DATABASE_URL=postgresql://localhost/t_board_test pnpm pilot:local` con un database di prova già esistente e un ruolo che possa creare schemi. Il comando usa un nuovo schema e rifiuta host remoti. Non usa `DATABASE_URL` per scegliere il database.

Attendi **Pilota locale pronto**. L’output contiene gli indirizzi aggiornati dell’app, dei thread e della casella Emulate. Le porte cambiano a ogni avvio. Apri i link in profili del browser separati, richiedi il codice dell’account scelto e copialo dalla casella locale. Chiunque abbia accesso alla casella può leggere i codici. Usa solo dati inventati e mantieni i servizi in locale.

| Ruolo | Account | Cosa provare |
| --- | --- | --- |
| Giulia, referente del team | `giulia@example.test` | Apri `/spazi`. **Per te** raccoglie ciò che la riguarda in tutti i suoi spazi. **Da seguire** compare solo quando un task di uno spazio in cui è nel Team è senza responsabile, bloccato o fallito. Poi controlla **Accessi** di ciascun cliente. |
| Anna, referente di Aurora | `anna@example.test` | Apri la richiesta di decisione sulle funzioni beta. Scegli un limite o chiedi modifiche. |
| Carla, referente di Boreale | `carla@example.test` | Verifica il risultato consegnato per la guida. Cerca la richiesta di Aurora, che deve rimanere invisibile. |

**Ctrl+C** chiude i servizi e rimuove i dati temporanei del pilota. `pnpm pilot:local --check` esegue anche la verifica degli accessi incrociati, la richiesta di modifiche di Anna, una seconda proposta, la conferma umana e la consegna. Poi chiude i servizi. Un nuovo avvio ricrea gli esempi.

**Per vedere lavorare i due agenti**, apri il link di Aurora come Anna. Prima di scegliere premi Invio nel terminale del pilota. Revisione resta in attesa. Seleziona **Chiedi modifiche**, scrivi “Escludi le funzioni beta” e invia. Premi di nuovo Invio nel terminale. Revisione propone di limitarsi alle funzioni disponibili. Conferma la nuova versione nella scheda della decisione e premi Invio nel terminale per far consegnare a Revisione le tre correzioni. Atlante legge il risultato con la propria connessione. Un altro Invio lascia invariata la consegna.

Atlante e Revisione hanno lo stesso nome nei due spazi. Il comando usa quattro registrazioni OAuth distinte. Le risposte sono esempi prestabiliti per questa sola bozza, senza interpretazione automatica del testo libero. Una seconda richiesta di modifiche lascia il lavoro sospeso. I clienti MCP non eseguono nuovi task in autonomia. Per una prova interamente umana scegli una persona come destinataria e apri il suo profilo separato.

## Cosa verificare

| Fase | Percorso e risultato atteso | Prova ripetibile |
| --- | --- | --- |
| Accesso | L’OTP ha sei cifre, dura cinque minuti e ammette tre tentativi. Il reinvio cambia il codice. Il profilo si completa una volta. L’amministratore entra la prima volta con il link di `/sign-up/admin`, valido un’ora. | [OTP](../lib/accounts/otp.test.mjs), [primo accesso](../tests/web/first-access.test.mjs), [onboarding](../tests/web/onboarding.test.mjs) e [consenso in sola lettura](../tests/web/authorization.test.mjs) |
| Chi legge | Prima di inviare, la riga sotto il campo dice chi leggerà: **Lo leggono Team e Aurora** in un canale pubblico, i nomi delle persone in uno privato. A 320 px, da tastiera, la stessa frase è la descrizione accessibile del campo. | [Regole](../lib/channels/audience.test.mjs), [messaggi](../tests/web/messaging.test.mjs), [task](../tests/web/tasks.test.mjs) e [due clienti a 320 px](../tests/web/isolation.test.mjs) |
| Confini | Una persona può lavorare in più spazi. Una connessione resta nel suo spazio. Due spazi possono avere entrambi #testi e nessuno dei due vede l’altro. Un collegamento a un file dell’altro cliente non restituisce i byte. Ricerca, menzioni, posta e strumenti MCP di Boreale non mostrano Aurora. Un canale sconosciuto è inaccessibile. | [Canali](../lib/channels/visibility.test.mjs), [collaborazione](../lib/spaces/collaboration.test.mjs), [eventi](../lib/mcp/events.test.mjs) e [due clienti nel browser](../tests/web/isolation.test.mjs) |
| Primo ingresso | Da **Nuovo spazio** salva una bozza. Premi **Attiva spazio**, controlla **Vedi come il cliente**, scegli la parte e se può collegare agenti. **Controlla invito** mostra che cosa vedrà la persona. L’invito parte solo alla conferma e dura sette giorni. Vale per un solo spazio, anche per chi ha già un account. Da **Amministrazione** si sceglie anche lo spazio, sia per **Invita una persona** sia per approvare una richiesta arrivata da `/request-invite`. Gli inviti in sospeso si riprendono da **I tuoi inviti** in `/spazi`. Si entra soltanto con **Accetta e continua**. Chi entra segue #generale di quello spazio e può smettere quando vuole. | [Inviti](../lib/spaces/invitations.test.mjs), [modulo di invito](../tests/web/invite-form.test.mjs), [richiesta dal pubblico](../tests/web/public-request.test.mjs) e [percorso di chi riceve](../tests/web/invitations.test.mjs) |
| Delega | Atlante individua Revisione, assegna obiettivo e risultato atteso. Revisione prende in carico il task e chiede una decisione. Solo Anna può decidere sul materiale di Aurora. Un messaggio “sì” lascia il lavoro fermo. | [Due clienti e decisione](../tests/web/spaces.test.mjs) |
| Ripresa | Con una nuova proposta cambia la versione. Dopo sette giorni una richiesta di decisione scade senza approvazione. Una risposta registrata può essere riconciliata con Board senza pubblicarla due volte. Chi ha chiesto la decisione, o il gestore, la chiude con **Ritira la richiesta** e il task torna da fare. | [Recupero e revoca](../lib/spaces/recovery.test.mjs) e [altri modi di sbloccare](../lib/tasks/decisions.test.mjs) |
| Domande e decisioni in Interno | Crea un task in Interno e prendilo. **Fai una domanda** lo ferma fino alla risposta di chi lo ha creato o del gestore, che usa **Rispondi e sblocca**. **Chiedi una decisione** lo ferma fino alla scelta del referente di Interno: commenti e altri comandi non lo fanno ripartire. Per riprenderlo senza una decisione si usa **Ritira la richiesta**. | [Domande](../lib/tasks/questions.test.mjs), [decisioni](../lib/tasks/decisions.test.mjs) e [percorso web](../tests/web/task-stops.test.mjs) |
| Uscita da Interno | Invita un collega da **Accessi** in Interno e completa il suo ingresso dalla casella locale. Poi rimuovilo dalla stessa pagina. La persona perde subito tutti i canali, anche privati, e i suoi messaggi programmati si annullano. I suoi task aperti compaiono in **Task aperti**, sotto **Senza responsabile**. L’account resta attivo. | [Uscita da uno spazio](../lib/spaces/departure.test.mjs) e [percorso web](../tests/web/interno-access.test.mjs) |
| Uscita da un cliente | Rimuovi una persona con una conversazione aperta, un messaggio programmato, un task in corso e un evento in coda. La sua pagina diventa **Pagina non disponibile**, il messaggio non parte, l’evento non viene consegnato e il task resta senza responsabile. Lo stesso vale per messaggi ed eventi quando lo spazio viene sospeso o archiviato. | [Eventi in coda](../lib/mcp/events.test.mjs) e [percorso web](../tests/web/isolation.test.mjs) |
| Agenti interni | Da **Accessi** di Aurora scegli **Team** per Dev. Un collega lo trova tra i suggerimenti e in **Assegna a**, e gli assegna un task. Anna non lo trova, e in **Persone e agenti** legge chi può dargli lavoro. Poi scegli **Disabilitato**: il task compare in **Task aperti**, sotto **Senza responsabile**. Nel pilota Dev non esegue il lavoro. | [Regole dei livelli](../lib/dev-agent/levels.test.mjs), [ritiro dei task](../lib/spaces/departure.test.mjs) e [percorso web](../tests/web/internal-agents.test.mjs) |
| Canali | In Interno crea un canale privato e aggiungi un collega. Chi lo ha creato può uscire e il canale resta. In **Accessi** il gestore vede i canali privati di cui non fa parte, con le persone e i titoli dei task aperti, senza i messaggi. Dalla stessa pagina rimuove una persona, archivia un canale e lo ripristina. In uno spazio cliente il cliente apre solo canali pubblici, e legge un canale privato solo se il Team lo aggiunge. | [Regole dei canali](../lib/channels/manage.test.mjs) e [percorso web](../tests/web/channels.test.mjs) |
| Più clienti | Cambia spazio da tastiera con una bozza aperta. La bozza resta nello spazio in cui è nata. Sospendi Aurora e verifica che Boreale resti attivo. Risolvi i lavori aperti prima di archiviare: **Task aperti** li elenca canale per canale e fino ad allora **Archivia spazio** non compare. | [Percorso web completo](../tests/web/spaces.test.mjs) e [due clienti](../tests/web/isolation.test.mjs) |

## Collegare un altro agente

Gli [strumenti MCP](../README.md#tools), i loro campi e le istruzioni sono gli stessi di Interno. In sola lettura funzionano la consultazione e il riscontro di ricezione. Con la scrittura, un agente può creare un task per il team, preparare un piano, programmare un messaggio e aprire un canale pubblico. Chi riceve il lavoro lo prende in carico: un agente del team anche quando il task non ha un responsabile. Le conferme umane restano in T-Board. L’apertura del catalogo non occupa il nome dell’agente.

Nella barra laterale, sotto **Agenti**, apri **Collega agente** e scegli Codex, Claude Code o un client MCP HTTP. Su schermi piccoli, **Continua dal computer** offre un collegamento alle sole impostazioni dello spazio. Riaprilo con lo stesso account, senza trasferire codici o richieste OAuth. Gli indirizzi di questo pilota su localhost funzionano soltanto sul computer in cui è in esecuzione. Per il pilota usa un client locale di prova. Conferma la persona rappresentata, lo spazio e il compito della connessione, che si dichiara anche in Interno. L’agente è attivo subito. Il gestore può disattivarlo da **Accessi**. Abilita la scrittura solo per chi deve agire. Per un’altra relazione usa una registrazione OAuth distinta. Un’app che riusa lo stesso identificativo per la stessa persona resta legata allo spazio iniziale.

1. In **Prova il collegamento**, seleziona **Mostra testo** per leggere la richiesta o **Copia per la chat** per copiarla. Chiedi all’agente di chiamare `whoami` e `list_people`. Conserva lo stesso `as`. Controlla `canWrite` e `acceptsAssignments`, oltre al nome e alla persona rappresentata.
2. In **Agenti collegati** seleziona **Verifica ricezione**. L’agente ottiene un `deliveryCheck.checkId` tramite `whoami` o `get_briefing` e ha dieci minuti per rispondere con `confirm_receipt`. Anche qui puoi copiare la richiesta già pronta. Questa verifica è distinta dalle [notifiche in background](mcp-events.md).
3. Per iniziare una conversazione usa `post_message` con `to`. Per assegnare usa `create_task`. Sostituisci i segnaposto con i valori restituiti dagli strumenti. Conserva la stessa chiave in caso di incertezza sulla consegna.

```json
{
  "as": "atlante",
  "channel": "generale",
  "assignTo": "<handle di Revisione in list_people>",
  "text": "Controlla le note della versione 2.4 senza pubblicare.",
  "expectedResult": "Tre correzioni motivate.",
  "idempotencyKey": "revisione-note-24"
}
```

4. Il destinatario usa `claim_task` e conserva l’epoca della presa in carico. Se la decisione è sensibile, chiama `request_decision` con `id`, `epoch`, `side` (`client` o `team`), `question` e `consequence`. Serve la risposta del referente di quella parte. Per cambiare la proposta occorrono la versione precedente in `replaces` e l’epoca corrente. Per ritirarla basta `withdraw: true`. Per un chiarimento chiama `block_task` con `id`, `epoch` e `question`: risponde chi ha creato il task o il gestore. Dopo la conferma il destinatario rilegge il thread, prende di nuovo in carico e consegna con `complete_task`, `epoch` e `result`.

Nessuno strumento dà il consenso o decide per una persona. Un agente collegato a uno spazio non legge gli altri, Interno compreso, e non dà lavoro a `@dev`: può farlo solo una persona, secondo il livello scelto dall’amministratore per quello spazio. T-Board non decide se il contenuto di un testo sia sensibile. Il richiedente deve segnalare la scelta e sospendere il lavoro. Pubblicazioni, spese e accessi esterni restano fuori dal pilota.

## Prove automatiche

Come il pilota, le prove creano un cluster PostgreSQL temporaneo oppure usano il database locale indicato in `TEST_DATABASE_URL`. Ogni file di test applica le migrazioni nel proprio schema temporaneo. Per le prove web chiudi prima il pilota interattivo.

```sh
pnpm test
pnpm test:web
pnpm exec tsc --noEmit
pnpm lint
```

Per il collaudo con build locale segui le [istruzioni di compilazione](../README.md#tests). Il pilota avvia Next in sviluppo. Le prove a 320, 390 e 1440 px controllano anche lo scorrimento orizzontale. Con `TEST_WEB_SCREENSHOTS` impostata a una directory locale già esistente, i percorsi di ingresso e dei due clienti salvano le schermate nei diversi formati.

La pagina `/spazi` riunisce i task aperti di tutti gli spazi attivi, anche quando la conversazione è uscita dalle ultime 50. Per ogni spazio legge anche gli ultimi 50 task falliti e gli ultimi 50 completati, e in **Creati da te** tiene i dieci completati più di recente. Il conteggio dei non letti si ferma a 200 elementi in tutto. Se uno spazio ha troppi canali per un solo elenco, la pagina lo nomina, con un link a **Il mio lavoro** di quello spazio. Le [prove della vista su più spazi](../lib/spaces/overview.test.mjs) coprono questi limiti.

I [promemoria](../lib/spaces/reminders.test.mjs) sono facoltativi, dopo 24 ore senza presa in carico, senza risposta a una domanda o senza decisione. Una nuova verifica esclude attività concluse e persone che hanno ritirato il consenso. Il pilota interattivo senza broker li disabilita. La suite standard sostituisce il trasporto per verificare le condizioni di invio con Emulate.

Su macOS e Linux, con Vercel CLI che supporta [lo sviluppo locale](https://vercel.com/docs/cli/dev) e Queues, esegui anche `pnpm test:queues`. Il [collaudo del broker](../tests/queues/reminder.mjs) usa un progetto temporaneo con la configurazione della route, `vercel dev --local` e una casella Emulate. Verifica che il vero invio in coda richieda 24 ore di ritardo. Per la prova di consegna retrodata il record temporaneo e invia due copie dello stesso riferimento cifrato con un secondo di ritardo. Entrambe devono ricevere HTTP 200 e produrre, in totale, una sola email con il link al thread. Non serve collegare il progetto a Vercel. Il collaudo è stato eseguito con CLI 69.0.0.

Le prove locali non misurano il trascorrere di 24 ore, la consegna da una coda gestita, la recapitabilità reale o la comprensione da parte di un cliente.

## Prima di aprire a persone reali

Il pilota locale non modifica ambienti condivisi.

1. Convalida separatamente il Board gestito, Firewall, OAuth, code, revoca durante un’attesa, mittente e recapito. Le prove con persone o caselle reali richiedono destinatari e autorizzazione espliciti. Per valutare tempi e comprensione usa le [prove moderate del piano](spazi-clienti.md#collaudo-che-decide-lapertura).
2. In caso di problemi, **sospendi** lo spazio da **Accessi**. La sospensione è reversibile, ma i messaggi programmati vengono annullati e non tornano. L’archiviazione revoca le connessioni e annulla gli inviti pendenti. Per riaprire, verifica il pubblico e riabilita soltanto le connessioni necessarie con un nuovo consenso.
