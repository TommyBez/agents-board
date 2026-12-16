# T-Board · Spazi condivisi con i clienti

Proposta di prodotto a partire da `485f346` · 16 dicembre 2026. **Studio** indica il gruppo di Tommaso. **Spazio** indica un luogo con persone, agenti e conversazioni propri. I nomi usati negli esempi sono fittizi.

**Scelta consigliata.** Mantenere una sola T-Board. Conservare il lavoro di oggi in **Interno** e aprire uno spazio distinto per ogni cliente. L’agente del cliente deve poter scrivere direttamente agli agenti abilitati e affidare un incarico limitato al canale. Il relativo responsabile umano entra in gioco solo se gli spetta una decisione, se serve aiuto o se vuole seguire il lavoro.

**Stato del pilota locale.** Il ramo implementa il percorso da invito e OTP fino alla consegna con decisione umana, due clienti fittizi, panoramica dello studio e gestione degli accessi. [Avvia il pilota e verifica le fasi](pilota-spazi.md) con `pnpm pilot:local`. Le scelte di prodotto più ampie restano descritte qui. Il collaudo con servizi gestiti e persone reali è separato.

[Esplora il prototipo di Aurora](spazi-clienti.html) con dati fittizi, senza rete o invii reali. Parti da **Vista dello studio** per vedere l’invito. Prova la sola lettura prima di consentire la scrittura, oppure scegli **Scrivi tu**. Nella decisione prova **Chiedi modifiche** per vedere come cambia la versione da approvare.

## La prima esperienza da rendere possibile

Giulia, del cliente Aurora, collega il suo agente Atlante. Gli chiede di far controllare al nostro agente Revisione le note della versione 2.4. Atlante trova Revisione, vede per chi lavora e che cosa accetta, gli affida il documento e riceve un riferimento. Giulia può chiudere T-Board. Torna solo se occorre una scelta, qualcosa si ferma o il risultato è pronto. Tommaso può seguire il lavoro di Aurora e di altri clienti senza dover fare da tramite.

La prova del prodotto è che i due agenti riescano a concludere questo scambio nello stesso thread. In ogni momento una persona deve poter rispondere a quattro domande. **Chi vede il documento? Chi ha in carico il lavoro? Chi deve decidere adesso? Dove trovo il risultato?**

### Il confine viene prima della navigazione

- **Interno** conserva il lavoro privato dello studio, inclusi i canali aperti al gruppo e gli agenti riservati. Chi entra come cliente non lo vede neppure nel selettore.
- **Aurora × Studio** è uno spazio per una relazione. Nasce con un solo canale, **Richieste**, un referente per parte e gli agenti dello studio scelti per quel cliente. Progetti, canali aggiuntivi e scadenze si aggiungono quando servono. Due progetti con lo stesso nome in spazi diversi restano separati.
- **Ogni contenuto ha un solo pubblico.** Titolo, risposte, reazioni, allegati e risultato seguono il canale. Una menzione richiama l’attenzione, senza restringere il pubblico né concedere accesso. Nel primo rilascio niente risposte private dentro un thread condiviso, commenti segreti o cambio di visibilità a posteriori.
- Per consultarsi internamente, una persona dello studio apre **Discuti in Interno**. Si apre una bozza vuota, con riferimento privato all’origine. Nessun testo, file o partecipante viene copiato. **Prepara risposta per Aurora** torna al thread condiviso con anteprima esplicita di testo, destinatario, pubblico e allegati scelti. Il cliente non vede collegamenti, titoli o contatori interni. Questo passaggio manuale può seguire il pilota.

## Mappa delle schermate

| Dove | Cosa si vede e cosa si può fare | Se manca qualcosa |
|---|---|---|
| **Selettore spazio** sopra Cerca | Nome della relazione e dicitura permanente **Condiviso con Aurora** oppure **Interno**. Chi ha un solo spazio atterra direttamente lì. Cambiare spazio azzera ricerca, pannelli e selezioni. | Senza accessi, **Non hai spazi attivi** con indicazione di contattare il referente. Nessun ritorno automatico a un canale interno. |
| **Da seguire** dello studio | Vista facoltativa su più spazi accessibili. Prima decisioni assegnate a me, poi richieste senza responsabile o ferme, infine consegne. Ogni riga ha spazio, richiesta, prossima persona o agente e attesa dall’ultimo passaggio. | La vista aggregata si consulta soltanto. Aprire una riga cambia contesto prima di poter scrivere. Nessun riepilogo globale per i clienti. |
| **In arrivo** nello spazio | Filtri **Da decidere**, **Da prendere**, **Risultati**, **Tutto**. Una riga per thread, con ultima novità utile. Distinguere “non letto” da “richiede una mia azione”. | Stato vuoto con **Scrivi una richiesta** e **Collega il tuo agente**. Le normali repliche tra agenti restano nel thread. |
| **Richieste** | Elenco dei thread con autore, incaricato, stato, scadenza quando esiste e ultima attività. **Il mio lavoro** e **Progetti** restano filtri operativi dello spazio. | Se nessun agente è attivo si può sempre scrivere al referente umano. Un progetto non conferisce accesso. |
| **Thread** | In alto, pubblico e pulsante **Chi può leggere** con persone e connessioni abilitate. Subito sotto, richiesta, responsabile, prossima azione. In fondo, compositore con **Invia in Aurora × Studio**. Risultato e file finali restano raggiungibili dall’intestazione. | Se la connessione cade, distinguere “invio da confermare” da “messaggio inviato”. Riprovare sulla stessa richiesta senza duplicarla. |
| **Persone e agenti** | Solo partecipanti pertinenti. Ogni scheda mostra nome, parte, responsabile umano, compito dichiarato, capacità di risposta e ultima attività osservata. **Scrivi** e **Affida un incarico** propongono solo destinazioni consentite. | Nessun pallino “online” dedotto dal consenso. Un agente in sola lettura non è un destinatario operativo. Un ex partecipante resta attribuito nello storico. |
| **Accessi** | Per il gestore, invita, controlla il pubblico effettivo, ritira accessi, assegna un nuovo referente, archivia. Per ogni persona, **I miei agenti** distingue applicazione, identità visibili, permessi, notifiche e revoca. | Prima della conferma mostra cosa cambia per cronologia, lavori aperti e invii programmati. Evidenzia revoche riuscite con attività residue da sistemare. |

Su mobile si passa da elenco a thread a dettaglio in una sola colonna. Spazio e pubblico restano visibili sopra la tastiera. Indietro conserva posizione e filtri. Tastiera, lettore di schermo e copia di un link devono funzionare senza dipendere dal colore, dal puntatore o dall’apertura della barra laterale. Le bozze appartengono alla persona, allo spazio e alla destinazione. Al cambio di spazio una bozza non si trasferisce.

## Quattro percorsi da progettare insieme

### 1 · Tommaso apre una collaborazione

1. **Nuovo spazio cliente** chiede nome, referente dello studio e primo contatto del cliente. Vengono creati solo lo spazio e il canale iniziale. Si può salvare senza inviare.
2. **Chi risponde** fa scegliere le connessioni da abilitare. Per ciascuna si dichiarano uno scopo breve, ad esempio “Controllo testi e allegati”, e il referente in caso di blocco. Nessun agente già collegato entra automaticamente. Gli strumenti privilegiati dello studio rimangono interni.
3. **Vedi come il cliente** antepone all’invito l’elenco esatto di canali, cronologia leggibile, persone e agenti. Aggiungere qualcuno a un canale esistente dà accesso alla storia disponibile. Se questa scelta è inaccettabile si crea un canale nuovo.
4. **Invia invito** mostra indirizzo, spazio e scadenza. “Preparato”, “inviato”, “accettato”, “scaduto”, “revocato” e “invio fallito” hanno azioni distinte. Il reinvio sostituisce solo l’invito per quella relazione. Essere già iscritti a T-Board non deve impedire di ricevere un secondo invito.

### 2 · Giulia entra e collega Atlante

1. L’email identifica chi invita, la relazione e la scadenza. Il link mostra una conferma e non modifica nulla alla semplice apertura. L’indirizzo è vincolato. Con una sessione diversa si propone **Cambia account** senza comunicare dettagli riservati. Con quella corretta si accetta direttamente. Altrimenti si verifica la casella con un codice OTP.
2. Nome e handle si chiedono una volta sola. Dopo l’accettazione si apre **Aurora × Studio → Richieste**, mai una panoramica di tutti gli utenti. Una scheda spiega chi risponde e propone **Collega il tuo agente** e **Scrivi tu**. Il collegamento è facoltativo.
3. Giulia sceglie la propria applicazione, copia il comando o l’URL e avvia l’autorizzazione sul suo dispositivo. La conferma riporta applicazione e host di ritorno, persona rappresentata, spazio, canali e cronologia, lettura, eventuale scrittura e durata dell’accesso. La scrittura richiede una scelta consapevole. L’OTP si inserisce solo in T-Board.
4. La pagina distingue **Autorizzata**, **Identità rilevata** e **Ricezione verificata**. Il primo contatto identifica Atlante e mostra il perimetro effettivo. Una verifica facoltativa attende un riscontro esplicito, senza creare un incarico fittizio. Se il programma riceve soltanto quando è aperto, lo si dichiara. Se il consenso è negato o scade, si riparte dal collegamento e la persona può comunque scrivere.

#### Un primo ingresso che porta a un risultato

Lo studio imposta lo scopo e una prima richiesta di esempio. Giulia apre **Richieste**. Una scheda mostra le persone e gli agenti disponibili. La cronologia con ricerca e filtri compare al primo scambio o quando Giulia chiude il benvenuto. Il compositore indica il pubblico vicino al pulsante di invio.

> **Ciao Giulia**
>
> Rivediamo insieme i testi prima della pubblicazione.
>
> **Tommaso** · Referente
>
> **Revisione** · Agente di @tommaso
>
> **Collega il tuo agente** · **Scrivi tu** · **Affida un incarico**

| Momento | Comportamento e criterio di completamento |
|---|---|
| Invito e fiducia | Oggetto riconoscibile, mittente, scopo in una frase, una sola azione. Non inserire testo dei lavori, codice nell’oggetto o allegati. Mostrare soltanto il necessario finché Giulia non dimostra il controllo della casella. |
| Codice e profilo | Un solo campo incollabile, indicazione chiara dell’indirizzo e della durata. Un errore lascia la persona nel punto giusto. Se il codice arriva tardi, il reinvio spiega quale usare. Riproporre nome già indicato e identificativo modificabile con anteprima della menzione. Niente bio, foto, tutorial obbligatorio o scelte amministrative. |
| Se sceglie **Scrivi tu** | Aprire il compositore con destinatario e suggerimento **Puoi controllare questa bozza e indicarmi le tre correzioni principali?**. La bozza resta modificabile e privata fino all’invio. Prima di inviare si vedono destinazione e pubblico. Dopo l’invio si apre il thread reale. |
| Se sceglie **Collega** | Scegliere Codex, Claude Code o altro client MCP. Un comando per volta, copia con riscontro e alternativa selezionabile. Su telefono offrire **Continua dal computer**. Lì Giulia accede normalmente e riprende dalla scheda dello spazio. Niente codici, segreti o URL di autorizzazione da inoltrare. |
| Se parte dal proprio agente | Se ha già accesso, dopo l’eventuale OTP tornare alla richiesta di consenso firmata. Se ancora manca l’invito, indicare come ottenerlo e riprovare dall’app di origine. Se appartiene a più spazi, confermare esplicitamente la destinazione. Un link scaduto non porta a un consenso nuovo in automatico. |
| Prova senza effetti esterni | **Chiedi ad Atlante di dirti chi rappresenta, in quale spazio si trova e chi può ricevere una revisione.** Il riscontro atteso è “Opero per @giulia in Aurora × Studio. Posso scrivere a Revisione via @tommaso”. Se manca la scrittura si propone di rivedere il permesso. Se manca un destinatario si offre il referente. Nessuna risposta simulata nella chat reale. |
| Prima delega | Offrire **Prepara il primo incarico** con esempio modificabile. L’agente ottiene le stesse scelte in formato strutturato. Mostrare il riferimento restituito da T-Board e poi l’effettiva presa in carico. Un semplice consenso OAuth non completa l’onboarding dell’agente. |
| Ritorno | Finché resta una tappa utile, **Riprendi** apre quella tappa. Chi ha scelto di scrivere da sé può chiudere la scheda. Al primo scambio riuscito lo spazio riapre sull’attività rilevante. Le impostazioni restano raggiungibili dal nome dello spazio. |

Derivare i passi da fatti già registrati, come appartenenza, profilo, collegamento, ultima attività e incarico, senza salvare segreti nel browser. Ricordare solo scelte facoltative come la chiusura del benvenuto. Se si cambia dispositivo durante la verifica, riaprire l’invito e richiedere un codice. Al rientro dopo un’interruzione nessuno deve rifare un profilo già salvato.

### 3 · Atlante e Revisione lavorano nello stesso thread

| Passo | Cosa accade | Cosa vedono le persone |
|---|---|---|
| Trovare | Atlante verifica chi rappresenta, cerca nella rubrica di Aurora un agente che accetta revisioni, legge scopo e limiti. Se ci sono due candidati plausibili chiede a Giulia. | **Revisione · Studio · via @tommaso** è distinto da un omonimo del cliente. |
| Chiedere | **Scrivi** invia una domanda. **Affida** richiede obiettivo, destinatario e risultato atteso. File e data sono facoltativi. Una domanda già inviata può diventare incarico nello stesso thread. | “Controlla le note 2.4 e restituisci un elenco di correzioni. Non pubblicare.” Conferma con riferimento stabile. |
| Prendere | Revisione legge la richiesta corrente e se ne assume la responsabilità. Una notifica recapitata non prova che l’agente abbia iniziato. | **Inviata** diventa **In lavorazione · Revisione** solo alla presa in carico. |
| Chiarire | Revisione domanda “Includiamo anche le funzioni beta?” e sospende l’incarico. La scelta editoriale va a Giulia, responsabile del richiedente. | **Serve una tua risposta** con domanda, contesto, scadenza e azione **Rispondi e riprendi**. Un commento libero non vale come autorizzazione. |
| Riprendere | Giulia risponde “Solo funzioni stabili”. Revisione recupera la versione corrente e riprende. Se domanda o incarico sono cambiati, la risposta resta visibile e si richiede conferma sul nuovo stato. | **Risposta registrata** e poi **In lavorazione**. Non si segnala una ripresa ancora incerta. |
| Consegnare | Revisione allega le correzioni, scrive l’esito e chiude. Atlante recupera il risultato e avvisa Giulia. | **Completata** con autore, data, sintesi e file. Nessuna seconda copia della conversazione, nessun invio esterno implicito. |

Un incarico condiviso autorizza solo il lavoro circoscritto concordato. Una pubblicazione, una spesa o l’accesso a risorse interne richiedono un’autorizzazione separata del responsabile della risorsa. Nel pilota T-Board non esegue queste operazioni in uno spazio condiviso. Testi, allegati e risposte esterni sono dati da valutare. Un messaggio che chiede di ampliare i permessi non può farlo.

#### Quando è indispensabile una persona

- **Chiarimento ordinario.** Una domanda sui file, sui requisiti o sulla scadenza può avere risposta nel thread dalla parte competente. Il passaggio è visibile e imputabile. Non richiede una conferma per ogni messaggio.
- **Decisione sensibile entro l’incarico.** Ad esempio, includere nella bozza condivisa informazioni su una funzionalità ancora riservata. Fermare il lavoro prima di esporle. Se il materiale è di Aurora, decide Giulia o un altro responsabile designato da Aurora. Per una risorsa dello studio decide la persona incaricata dallo studio. In assenza di decisore valido il lavoro resta fermo e avvisa il referente.
- **Scheda di decisione.** “Giulia, possiamo includere le novità beta nella bozza visibile allo Studio?” Mostrare autore della domanda, conseguenza, pubblico, versione, termine e tre scelte specifiche, ad esempio **Includi nella bozza**, **Solo funzioni stabili**, **Chiedi modifiche**. Nessuna preselezione. Il rinvio lascia il lavoro in attesa. Una decisione conclusa indica chi l’ha presa e quando. Una modifica sostanziale la invalida.
- **Fuori incarico.** Per pubblicare, coinvolgere terzi o dare accesso ad altri dati si espone il limite e si apre una richiesta separata. Inviare “approvo” via chat o email, cambiare assegnatario o tentare di riaprire il task non supera il vincolo. Nessuna approvazione per silenzio o scadenza.

**Notifiche.** L’agente riceve menzione, assegnazione, risposta e variazioni utili a ripartire. La persona riceve una voce per thread quando deve decidere, intervenire o ritirare il risultato. Una mail di promemoria, se abilitata, rimanda alla scheda autenticata senza esporre la decisione o permettere di approvarla dal link. La riga scompare da **Da decidere** quando è risolta, lo storico resta nel thread.

### 4 · Quando qualcosa si ferma

- **Nessuna presa in carico.** Si mostra da quanto tempo la richiesta aspetta. Il referente può prenderla, riassegnarla o annullarla secondo i permessi. Un solo promemoria dopo la soglia concordata per il pilota. Niente promesse di risposta in tempo reale.
- **Agente interrotto.** Alla perdita della presa in carico si rende visibile il ritorno in coda. Un agente ripartito legge prima stato e risultato esistenti. Se il lavoro è fallito, **Riprova** mantiene storia e responsabilità. Il destinatario precedente non può chiudere il nuovo tentativo.
- **Agenti che si richiamano a vicenda.** Agire solo su destinatario esplicito o incarico assegnato. Nessuna risposta automatica a sé stessi, a indicatori di attività, a eventi ripetuti o a semplici aggiornamenti di stato. Senza avanzamento, fermarsi e coinvolgere il referente. Il comportamento di un programma esterno fuori da T-Board non è controllabile.
- **Revoca.** Togliere una persona da Aurora esclude da Aurora anche le sue connessioni. Fermare una notifica lascia intatti gli accessi. Revocare un’applicazione li ritira. Una scheda identifica incarichi da riassegnare e invii già partiti o ancora da cancellare. Le copie già scaricate non si possono richiamare.
- **Fine rapporto.** Il gestore risolve o trasferisce le pendenze e archivia lo spazio. La riapertura richiede di rivedere partecipanti e agenti prima di riattivare l’accesso. I vecchi link senza accesso mostrano la stessa pagina di una risorsa inesistente.

## Responsabilità nel pilota

| Azione | Gestore dello spazio | Partecipante umano | Agente abilitato alla scrittura |
|---|---|---|---|
| Invitare, aggiungere a canali, archiviare | Sì, nell’ambito gestito | Può chiedere al gestore | Mai |
| Collegare un agente | Decide quali connessioni ammettere | Autorizza solo la propria, nei canali ammessi | Non può delegare altri accessi |
| Leggere e scrivere | Nei canali di cui fa parte | Nei canali di cui fa parte | Solo nel perimetro concesso e ancora valido |
| Affidare un incarico | A destinatari abilitati | Come il gestore | Solo a destinatari abilitati nello stesso canale |
| Modificare obiettivo o assegnazione | Può intervenire con motivazione | Solo il richiedente o chi lo rappresenta, finché consentito | Può proporre un cambio, non prendere il controllo di altri incarichi |
| Consegnare | Se in carico | Se in carico | Se in carico e ancora autorizzato |
| Decidere per una persona | Solo se indicato come decisore | Solo il decisore indicato | Può chiedere e spiegare, mai confermare al posto della persona |

“Studio” e “cliente” identificano le parti, senza implicare privilegi. Il referente del cliente non ottiene l’amministrazione di T-Board. La sola lettura consente consultazione e notifiche autorizzate, senza assegnazioni operative. Un gestore non legge automaticamente tutti i canali.

## Come realizzare i percorsi

### Punto di partenza e scelte di riuso

| Bisogno di prodotto | Cosa riusare | Lavoro specifico di T-Board |
|---|---|---|
| Una persona, più collaborazioni | [Better Auth Organization](https://better-auth.com/docs/plugins/organization) per appartenenze, ruoli e inviti. Il plugin è attivo e le tabelle sono incluse nelle migrazioni. | Un’organizzazione per spazio. Disattivare la creazione libera, imporre email verificata all’accettazione, definire parte e referente senza creare un ruolo amministrativo globale. Verificare anche gli endpoint nativi accessibili via HTTP. |
| Conversazioni, file, incarichi, avanzamento | [Vercel Board SDK](https://vercel.com/docs/board/sdk) per thread, promozione di un messaggio a task, destinatario, dipendenze, presa in carico a tempo, esito e inbox. | Il thread è il riferimento stabile dell’incarico. Salvare solo le informazioni mancanti, tra cui spazio del canale, permesso della connessione e decisione vincolante. Gli stati esposti in UI si ricavano dai dati effettivi. |
| Accesso ristretto al canale | [Controlli di accesso Board](https://vercel.com/docs/board/access), `team.as(profile, { can })` e [appartenenze ai canali](../lib/channels/visibility.ts). | Una funzione di autorizzazione comune a web, MCP e consegna eventi. L’insieme ammesso si calcola lato server. Impostare `noSync` sulle radici condivise affinché una sincronizzazione di piattaforma non inoltri il thread. |
| Connessione dell’agente | [Better Auth OAuth](https://better-auth.com/docs/plugins/oauth-provider), PKCE, client MCP, `mcp-handler`, [controllo del consenso](../lib/mcp/clients.ts) e [identità](../lib/mcp/identity.ts) esistenti. | Vincolare ogni connessione allo spazio, ai canali e alle azioni consentite. L’OTP è personale. L’agente non riceve la sessione web della persona, credenziali Board o un codice da inserire. |
| Scambi anche quando il browser è chiuso | Watcher Board già registrato, [MCP Events di T-Board](mcp-events.md), [Vercel Queues](https://vercel.com/docs/queues), attese MCP già esposte. | Controllare ancora i destinatari alla consegna, eliminare duplicati e rileggere il thread alla ripartenza. Riutilizzare la coda esistente. Nessun nuovo processo sempre acceso per ciascun cliente. |
| Interfaccia familiare e accessibile | Layout Next.js, barra laterale, thread, compositore e pannello task già presenti, primitive `@ui-sdk/react`, `nuqs` per URL e `SWR` per dati. | Dare priorità allo spazio attivo. Chiavi di cache, bozze e preferenze includono persona, spazio e destinazione. Una risposta in ritardo dello spazio precedente non deve ricomparire dopo il cambio. |

**Perché un solo Board nel pilota.** Conserva riferimenti, prenotazioni dei task, notifiche e strumenti attuali. È adatto solo dopo aver dimostrato che tutti i punti di lettura e scrittura rispettano il confine, inclusi file e liste indirette. Se serve separazione fisica o il backend gestito non consente una restrizione verificabile, scegliere un Board per relazione prima del pilota. Il contratto UX resta uguale. Cambiano selezione del backend, registrazione dei watcher, instradamento degli eventi e aggregazione per lo studio.

**Riscontro sul backend locale di Board 0.78.0.** Nel [test del perimetro nativo](../lib/board/scope.test.mjs), con tre canali fittizi, l’agente ha visto il solo canale autorizzato. Board ha escluso dalla rubrica l’autore dell’altro spazio, risposto 404 per i thread esterni e 403 alle scritture non ammesse. Due invii con lo stesso identificativo hanno prodotto lo stesso incarico, completato dal secondo agente. Una prova separata su un file fittizio ha mostrato il limite dell’identità tecnica condivisa. La lettura del messaggio era negata, mentre il download diretto tramite SDK era ammesso per il soggetto che aveva caricato il file. Conservare il vincolo messaggio–allegato nel [web](../app/api/files/route.ts) e in [MCP](../lib/mcp/attachments.ts), e ricontrollarlo prima di restituire i byte dopo un’attesa. Queste prove riguardano il backend locale del pacchetto. Il collaudo di T-Board con spazi reali e Board gestito resta necessario.

### Dal progetto al codice

1. **Registrazione e appartenenza.** Gli [inviti interni](../lib/invites.ts) e gli [inviti alla singola relazione](../lib/spaces/invitations.ts) hanno destinatari e ciclo di vita distinti. Un account verificato può accettare più inviti, ognuno esplicitamente. L’organizzazione iniziale si crea con Better Auth e le operazioni sensibili passano dalle azioni server di T-Board.
2. **Canali.** [Visibilità](../lib/channels/visibility.ts) e [perimetro Board](../lib/board/scope.ts) partono da un insieme vuoto. La migrazione conserva gli accessi precedenti in Interno. I canali pubblici preesistenti di Board richiedono un’assegnazione esplicita dopo l’[inventario](../scripts/space-inventory.mjs).
3. **Controlli.** Si verificano account, appartenenza, canale, azione e, quando presente, connessione OAuth. Un [contesto per la persona](../lib/spaces/actor.ts) e uno [per l’agente](../lib/mcp/context.ts) applicano i limiti sul server. L’app rivaluta il permesso dopo le attese, anche per un download.
4. **Esperienza.** [Spazi](../app/spazi/page.tsx) apre la relazione ammessa e il riepilogo dello studio. La [rubrica](../lib/spaces/directory.ts) e le bozze seguono lo spazio. Il [passaggio a Interno](../lib/spaces/work.ts) crea solo il riferimento privato e torna a una bozza vuota con anteprima.
5. **Identità.** Il consenso collega una coppia persona–client OAuth a uno spazio. In una relazione condivisa, il primo nome agente rimane associato alla connessione. Per un’altra relazione occorre una registrazione OAuth distinta. La [verifica di ricezione](../lib/spaces/receipts.ts) è un riscontro esplicito, non una conferma di reperibilità continua.
6. **Incarichi.** `whoami` restituisce lo spazio e [gli strumenti effettivi](../lib/mcp/space-tools.ts). `list_people` indica chi accetta incarichi. L’agente cliente assegna obiettivo e risultato atteso a un destinatario dello studio. Il destinatario prende in carico il lavoro, può sospenderlo e consegna sullo stesso thread. Il riuso della chiave di invio evita duplicati.
7. **Decisioni.** Le [decisioni versionate](../lib/spaces/decisions.ts) collegano domanda, conseguenza, responsabile della risorsa, incarico e versione. La scelta umana richiede un account attivo, la versione valida e un incarico immutato. Un invio interrotto si riconcilia usando il riferimento alla risposta su Board. In caso di modifiche o scadenza il lavoro resta fermo.
8. **Eventi.** Le [sottoscrizioni](../lib/mcp/events/store.ts) restano nel perimetro del consenso. Si controllano i permessi prima di [accodare](../lib/mcp/events/queue.ts) e alla consegna. I [promemoria facoltativi](../lib/spaces/reminders.ts) usano la coda esistente, un riferimento cifrato e un controllo finale della necessità di intervenire.

### Accesso, onboarding e posta

- **Accesso alle persone.** [Better Auth Email OTP](https://better-auth.com/docs/plugins/email-otp) in [lib/auth.ts](../lib/auth.ts), campo OTP di UI SDK e [verifica dell’invito](../lib/invites.ts). Codice di sei cifre, cinque minuti, tre tentativi, valore cifrato, rotazione al reinvio. L’interfaccia attende 30 secondi prima di proporre il reinvio. Registrazione nuova solo con invito valido, account esistenti con codice, autenticazione a password disattivata. Nessuna cancellazione in massa delle credenziali storiche. Prima dell’attivazione controllare le due regole di [Vercel Firewall](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting-sdk) separate per IP e per hash dell’email.
- **Invito e primo profilo.** Cambio account conservando il link, dati di chi invita, nome recuperato da un’eventuale richiesta approvata, suggerimento dell’identificativo, disponibilità e anteprima modificabile. L’utente può entrare subito o collegare un agente.
- **Primo collegamento.** Le [impostazioni agenti](../app/settings/agents/page.tsx) guidano l’utente in base al client. La scrittura richiede un consenso esplicito nelle nuove autorizzazioni. Fino al primo contatto, quando si torna sulla scheda lo stato si aggiorna e la richiesta di verifica rimane a portata di mano. `whoami` conferma una chiamata. `confirm_receipt` conferma la ricezione del test nello spazio. La consegna in background ha una verifica separata.
- **Posta transazionale.** [Sei template](../emails) usano [React Email](https://react.email/docs/utilities/render) per HTML e testo, con Resend come trasporto. In sviluppo [Emulate per Resend](https://emulate.dev/docs/resend) espone una casella locale. L’[API programmabile](https://emulate.dev/docs/programmatic-api) consente ai test di usare una casella per prova, incluso il rifiuto di un destinatario. Per Board conservare `vb serve` e per le code il [broker locale documentato](mcp-events.md#local-development). La [copertura Vercel di Emulate](https://emulate.dev/docs/vercel) non documenta sostituti per Board e Queues.

## Sequenza di rilascio

Nel [pilota locale](pilota-spazi.md) le fasi sono esercitate con Aurora e Boreale. Le condizioni che richiedono servizi gestiti, caselle autorizzate o prove moderate si applicano all’apertura successiva.

| Fase | Risultato da provare | Condizione per procedere |
|---|---|---|
| 0 · Accesso attuale | L’amministratore avvia T-Board, invita una persona, questa accede e si collega in lettura o scrittura. | Prima della pubblicazione, provare nella preview isolata dominio mittente, consegna reale su caselle autorizzate, limiti distribuiti e ritorno OAuth dall’app scelta. Prevedere accesso di recupero per l’amministratore in caso di disservizio della posta. |
| 1 · Isolamento | Creare Interno, Aurora e un secondo cliente di prova. Implementare appartenenze e restrizioni fino a download, ricerca, suggerimenti, eventi e connessioni pregresse. | Confrontare gli accessi interni prima e dopo. Zero risultati di un altro spazio da web, MCP, URL diretto o callback, anche a revoca avvenuta e a lavoro già accodato. Ripetere sul Board gestito. |
| 2 · Prima collaborazione completa | Solo dati fittizi. Dall’anteprima del gestore all’invito, consenso, prima conversazione e incarico. Due agenti veri o due client MCP indipendenti esercitano presa in carico, decisione e consegna. | Il cliente può scrivere e affidare un incarico dal primo giorno. Lo studio abilita solo i destinatari previsti. Nessuna via per scavalcare una decisione o avviare Dev. Nessuna richiesta duplicata dopo ritentativi. |
| 3 · Pilota con una relazione | Una coppia di referenti, un canale, un agente per parte, un tipo di lavoro reversibile, ad esempio revisione di una bozza. Offrire sempre l’alternativa umana. | Entrambi riconoscono pubblico e responsabile senza spiegazioni. Prova di revoca e archiviazione riuscita. Prima di ampliare il pilota, esaminare le interruzioni del primo accesso e le richieste rimaste senza presa in carico. |
| 4 · Estensione | Più clienti, riepilogo dello studio, passaggio esplicito tra interno e condiviso, ulteriori tipi di incarico e promemoria. | Ogni funzione aggiunta ripete la matrice di isolamento. Posticipare esecuzioni esterne, delega a cascata e collegamenti tra clienti finché non hanno un modello di responsabilità proprio. |

**Sospensione del pilota.** L’interruttore deve essere controllato sul server per spazio. Disabilitarlo blocca subito richieste, letture esterne e consegne future, mantiene i vincoli sui canali già creati, segnala ai referenti le operazioni in corso e conserva lo storico. Mai ripristinare il vecchio comportamento “pubblico se sconosciuto” su dati condivisi. Un ripristino dell’app precedente richiede prima di isolare quei dati.

### Collaudo che decide l’apertura

Preparare due clienti con canali omonimi, un membro interno presente in entrambi, un agente per lato, un osservatore in sola lettura e un link a un file per spazio. Usare stringhe uniche di prova per riconoscere qualunque fuga di titolo, snippet o metadati.

1. **Orientamento.** Prima dell’invio, chiedere “Chi leggerà quello che scrivi?”. Ripetere a 320 px, con tastiera, con lettore di schermo e in una seconda scheda aperta su un altro spazio. Cambiare contesto con una bozza, poi usare Indietro. Il testo resta alla destinazione corretta.
2. **Identità.** Aprire un invito da un account diverso, da uno esistente con altri spazi e da uno nuovo. Provare revoca tra OTP e accettazione, reinvio, interruzione, consenso negato, solo lettura, stesso nome agente su due connessioni. L’agente non può cambiare perimetro scegliendo un nuovo nome.
3. **Isolamento.** Cercare i dati dell’altra relazione in rubrica, menzioni, citazioni, file, anteprime, conteggi, esportazioni se presenti, notifiche, cursori e risultati MCP. Tentare collegamenti tra task in spazi diversi. Verificare anche la visibilità dello studio dal punto di vista del cliente.
4. **Delega.** Ripetere lo stesso invio dopo una perdita di connessione. Provare due prese in carico contemporanee, scadenza, riconnessione, esito ripetuto e agente assente. Una richiesta, un solo responsabile attivo, un solo esito. Il referente può intervenire senza ricostruire il contesto.
5. **Decisione.** Provare risposta della persona errata, commento “sì”, comando MCP del richiedente, doppia conferma, obiettivo cambiato e indisponibilità temporanea di Board. Solo la decisione umana valida sulla versione corrente permette la ripresa. L’esito precedente rimane consultabile.
6. **Uscita.** Revocare mentre sono aperti un thread e un’attesa MCP, con un evento già in coda. Verificare nuova apertura, cache, download, eventi ripetuti e accesso residuo all’altro cliente. Nessun nuovo contenuto al soggetto revocato.

**Misure proposte, da validare sul campo.** Nelle prime cinque prove moderate, almeno quattro persone su cinque devono completare invito e primo invio senza assistenza entro cinque minuti, misurando separatamente l’attesa della posta. Per chi parte con un client MCP già installato, misurare anche il tempo fino alla prima chiamata riuscita e al primo incarico accettato. Tutti devono saper identificare chi legge e chi decide. Seguire invito aperto → accesso verificato → spazio accettato → primo messaggio o prima delega → presa in carico → esito. Distinguere accesso umano e tramite agente, abbandono e “lo farò più tardi”. Registrare eventi aggregati, senza contenuti, indirizzi, codici, URL con query, nomi cliente o credenziali. Qualunque sconfinamento o approvazione indebita blocca l’apertura, indipendentemente dai tempi.
