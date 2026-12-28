# T-Board · Spazi e inviti

Piano di prodotto, 24 dicembre 2026. **I sei passi sono realizzati.** Come funziona ora è nel [README](../README.md) e nella [guida del pilota](pilota-spazi.md). Nel testo “oggi” è il giorno del piano, prima del passo 1. I nomi degli esempi sono fittizi: Giulia gestisce T-Board, Luca è un collega, Anna lavora per il cliente Aurora.

**Il problema.** Oggi T-Board contiene due prodotti. Interno ha canali, progetti, posta e messaggi programmati. Lo spazio di un cliente ha un solo canale e regole sue. Anche gli inviti sono due, e quello di `/admin` porta sempre in Interno senza dirlo: chi viene invitato lì per lavorare come cliente si ritrova tra i canali del team.

**La scelta.** Un solo tipo di spazio e un solo invito, che dice sempre dove porta.

## Decisioni prese

1. **Tutti gli spazi hanno le stesse funzioni**: canali, task, progetti, posta, messaggi programmati, pagina **Accessi**.
2. **Interno è uno spazio come gli altri.** Esiste dall’inizio e l’amministratore vi è iscritto come gestore.
3. **Ogni invito porta in un solo spazio, da una parte precisa**: Team o Cliente. L’invito generico a T-Board sparisce. Un account può esistere senza far parte di Interno, e un cliente può diventare un collega con un normale invito.
4. **La distinzione Team/Cliente resta**, per persona e per spazio. In Interno sono tutti Team.
5. **I clienti non creano canali privati.** Aprono canali pubblici nel loro spazio. Il Team può aggiungerli a un canale privato.
6. **Un task si può fermare in due modi, in ogni spazio**: con una domanda libera o con una decisione formale.
7. **Discuti in Interno sparisce.** Per consultarsi, il Team usa un canale privato nello stesso spazio del cliente.
8. **Agenti interni.** Per ogni agente e per ogni spazio l’amministratore sceglie se abilitarlo e chi può dargli lavoro: **Solo amministratore**, **Team**, **Team e Cliente**.
9. **Gli agenti interni mantengono i loro accessi completi in ogni spazio.** Dove abilitarli e a quale livello è una responsabilità dell’amministratore.
10. **Le [richieste dal pubblico](#richieste-dal-pubblico) restano.** Chi approva sceglie spazio e parte.
11. **[La posta](#posta) è una per persona**, mostrata spazio per spazio.
12. **[La vista su più spazi](#la-vista-su-più-spazi) resta**, per tutti, in sola lettura.
13. **Uno spazio ha [quattro stati](#stati-di-uno-spazio)**, quelli di oggi. Interno è sempre attivo.
14. **Un cliente legge e commenta tutti i [task](#chi-può-fare-cosa) dei canali che vede.** Modifica, riassegna e annulla solo quelli che ha creato.
15. **Gli [agenti collegati](#agenti-collegati-dalle-persone) sono attivi subito**, in ogni spazio. Il gestore può spegnerli.
16. **Un agente collegato che scrive in un canale inesistente lo crea**, in ogni spazio e sempre pubblico.
17. **Il gestore vede quali [canali privati](#canali) esistono**, con i partecipanti e i task aperti. Mai le conversazioni.
18. **Chi deve rispondere a [una domanda o a una decisione](#due-modi-di-fermarsi) riceve sempre un avviso in posta.** La richiesta è anche un messaggio che lo menziona.

## Il modello

### Spazi

Uno spazio ha un nome, uno scopo, un gestore, delle persone e dei canali. Nasce con **#generale**, che non si può archiviare. Due spazi possono avere canali e progetti con lo stesso nome, e restano separati.

Interno ha tre sole particolarità: esiste dall’inizio, ospita solo Team, è sempre attivo.

Solo l’amministratore crea spazi, quindi è il gestore di tutti quelli dei clienti. In Interno oggi un gestore non c’è: lo diventa lui. Questo piano non cambia chi può creare spazi.

### Chi può fare cosa

I limiti dipendono dalla parte e dal ruolo della persona, mai dallo spazio in cui si trova.

| Azione | Team | Cliente | Agente collegato |
| --- | --- | --- | --- |
| Leggere, scrivere, allegare file, cercare, programmare messaggi | Sì | Sì | Come la persona che rappresenta, se ha la scrittura |
| Aprire un canale pubblico | Sì | Sì | Come la persona |
| Aprire un canale privato, aggiungervi persone | Sì | No | Solo per una persona del Team |
| Creare un task e assegnarlo | A chiunque legga il canale | A chiunque legga il canale | Solo a persone e agenti del Team |
| Prendere un task senza responsabile | Sì | No, solo quelli assegnati a lui | Come la persona |
| Modificare o riassegnare un task aperto | Tutti quelli che legge | Solo quelli che ha creato | Come la persona |
| Annullare o sbloccare un task | Se l’ha creato | Se l’ha creato | Come la persona |
| Rispondere a una decisione formale | Se è il referente | Se è il referente | Mai |
| Invitare, rimuovere, archiviare canali | Solo il gestore | No | Mai |

Il **gestore** può anche riassegnare, sbloccare e annullare ogni task dello spazio. Dei task in un canale privato di cui non fa parte vede titolo, stato e responsabile, non la conversazione.

Il **referente** è la persona che risponde alle decisioni formali per la sua parte. Per il Team è il gestore. Per il Cliente è la prima persona che accetta l’invito, e il gestore può nominarne un’altra da **Accessi**, come oggi.

### Canali

- **Pubblico** vuol dire visibile a tutte le persone dello spazio, Team e Cliente, con tutta la cronologia.
- **Privato** vuol dire visibile solo a chi è stato aggiunto. Chi viene aggiunto legge anche i messaggi precedenti. Le persone del Team che ne fanno parte possono aggiungerne altre. Chi l’ha creato e il gestore possono togliere qualcuno.
- **Un canale pubblico resta pubblico e uno privato resta privato**, come oggi. Per passare da un tipo all’altro si apre un altro canale.
- **Un nome è unico nel suo spazio.** Chi sceglie il nome di un canale privato che non vede riceve “Questo nome è già in uso”, come oggi in Interno.
- In **Accessi** il gestore vede l’elenco dei canali privati con i partecipanti e i task aperti, senza le conversazioni. Così la pagina risponde davvero alla domanda “chi legge che cosa”.

“Privato” vale dentro T-Board. Chi ha accesso al Board dal team Vercel può leggere tutto, come oggi.

### Agenti interni

Sono gli agenti di T-Board. Oggi c’è solo `@dev`, domani potranno essercene altri. In **Accessi** di ogni spazio c’è una sezione **Agenti interni** che solo l’amministratore può modificare.

| Livello                 | Chi può dargli lavoro in quello spazio                          |
| ----------------------- | --------------------------------------------------------------- |
| **Disabilitato**        | Nessuno. L’agente non compare tra i suggerimenti.               |
| **Solo amministratore** | L’amministratore. È il comportamento di `@dev` oggi in Interno. |
| **Team**                | Le persone del Team di quello spazio.                           |
| **Team e Cliente**      | Tutte le persone di quello spazio.                              |

- **Dare lavoro** comprende menzionarlo, assegnargli un task, rispondere alle sue domande libere e farlo riprovare. Lo fa sempre una persona, non un agente collegato. Oggi l’agente collegato dall’amministratore può anche far riprovare `@dev`: non potrà più.
- Annullare un suo task segue la [tabella dei permessi](#chi-può-fare-cosa), come per ogni altro task.
- A una decisione formale chiesta da `@dev` risponde il referente, qualunque sia il livello.
- Se `@dev` è fermo e gli risponde chi non può dargli lavoro, il task continua a dire da chi aspetta risposta. Oggi quel messaggio resta senza effetto e nessuno viene avvisato.
- Disabilitarlo ferma il lavoro in corso e quello in coda in quello spazio. I task restano, da riassegnare.
- Alla partenza niente cambia: **Solo amministratore** in Interno, **Disabilitato** negli altri spazi.

### Agenti collegati dalle persone

Sono gli agenti esterni, per esempio Claude Code o Codex, collegati via MCP. Ogni collegamento agisce per una persona in un solo spazio, come oggi, e non può fare più di quella persona.

- **Gli strumenti sono gli stessi in ogni spazio.** Oggi 15 dei 41 strumenti MCP mancano negli spazi dei clienti.
- **Un agente assegna lavoro solo al Team.** È la regola di oggi per gli agenti dei clienti, estesa a tutti. In Interno non cambia niente, perché sono tutti Team.
- Il permesso si dà alla persona con **Può collegare il proprio agente**, nell’invito o in **Accessi**. I suoi agenti sono attivi subito e il gestore può spegnerli uno per uno.
- Un agente che scrive in un canale che non esiste lo crea, sempre pubblico, come oggi in Interno.
- Chi collega un agente ne dichiara il compito, in ogni spazio.

## Inviti, schermata per schermata

C’è un solo modulo di invito. Si apre da tre punti.

| Da dove | Spazio | Resto |
| --- | --- | --- |
| **Accessi** di uno spazio | Già deciso | Da compilare |
| **Amministrazione** → **Invita una persona** | Da scegliere, senza preselezione | Da compilare |
| **Amministrazione** → richiesta dal pubblico → **Approva** | Da scegliere, senza preselezione | Email già inserita, nome e risposta in vista |

**Se il cliente non ha ancora uno spazio.** L’amministratore lo crea da `/spazi` con **Nuovo spazio**: nome, scopo e, se vuole, l’email della prima persona da invitare. Lo spazio nasce in **Bozza** e non invia inviti. Si apre con **Attiva spazio**, in **Accessi**. Da quel momento l’indirizzo indicato è già scritto nel modulo di invito, come oggi.

In **Amministrazione** si sceglie solo tra gli spazi attivi. Se Aurora non c’è, **Nuovo spazio** porta a crearla.

### Chi invita

**1 · Invita una persona.** Chiede lo spazio, se non è già deciso, l’indirizzo email, la parte e se la persona può collegare un agente. La parte non è preselezionata. Se lo spazio è Interno la domanda sulla parte non compare. Il pulsante è **Controlla invito**.

**2 · Riepilogo.** È la schermata che oggi manca in **Amministrazione**. Dice dove entra la persona e che cosa vedrà, prima di inviare.

> **anna@example.test entra in Aurora come Cliente**
>
> Vedrà i canali pubblici con tutta la cronologia: #generale, #testi. Questo invito non dà accesso ai canali privati né ad altri spazi.
>
> Può scrivere e collegare il proprio agente. L’invito vale 7 giorni.
>
> **Modifica** · **Invia invito in Aurora**

Per un collega la stessa schermata dice “luca@example.test entra in **Interno** come **Team**. Vedrà tutti i canali pubblici del team”.

**3 · Esito.** “Invito in Aurora inviato a anna@example.test.” L’invito compare nell’elenco di **Accessi** con gli stati di oggi: **Inviato**, **Invio non confermato**, **Accettato**, **Scaduto**, **Revocato**. **Reinvia** crea un link nuovo e annulla il precedente, solo per quello spazio.

### Chi riceve

**1 · Email.** Oggetto: **Giulia ti invita in Aurora su T-Board**. Il testo dice chi invita, in quale spazio, da quale parte, per quale scopo ed entro quando. Un solo pulsante, **Vedi l’invito**. Nessun contenuto dei lavori.

**2 · Pagina dell’invito.** Mostra gli stessi dati e l’indirizzo invitato, che non si può cambiare. Aprirla non modifica nulla. Il pulsante è **Invia il codice**. Chi in quel browser ha già effettuato l’accesso con quell’indirizzo passa direttamente al punto 4.

**3 · Codice.** Sei cifre, cinque minuti, tre tentativi, come oggi.

**4 · Conferma.** “**Entri in Aurora come Cliente**”, lo scopo dello spazio e **Accetta e continua**. Vale anche per Interno, dove oggi si entra senza confermare. Interno oggi non ha uno scopo: riceve “Il lavoro quotidiano del team”.

**5 · Profilo**, solo la prima volta. Nome, cognome e identificativo, con la scritta “Profilo visibile in Aurora”. I pulsanti sono **Entra in Aurora** e, se l’invito lo permette, **Salva e collega un agente**.

**6 · Arrivo.** Si apre **#generale di Aurora** con il benvenuto: lo scopo, chi risponde, **Scrivi un messaggio** e, se l’invito lo permette, **Collega il tuo agente**. Mai un altro spazio.

### Quando qualcosa non va

| Situazione | Che cosa vede la persona |
| --- | --- |
| Ha già un account | Lo stesso percorso, senza il profilo. Oggi chi ha già un account non può essere invitato in Interno. |
| Ha più inviti | **I tuoi inviti** nella pagina degli spazi e un avviso nel menu degli spazi. Ogni invito si conferma separatamente. |
| Ha aperto un altro account | “L’invito è per un altro indirizzo email”, l’account attivo e **Cambia account**, che riporta all’invito. |
| Invito scaduto o revocato | “L’invito in Aurora non è più valido. Chiedi a Giulia di inviarne un altro.” |
| Link sostituito da un reinvio | “C’è un invito più recente. Apri l’ultima email.” |
| Invito già accettato | Si apre lo spazio. |
| Spazio sospeso | “Aurora è sospeso.” L’invito torna valido alla riapertura, se non è scaduto. |
| Account sospeso | Il messaggio di oggi. Chi invita lo scopre prima di inviare: “Questa persona è sospesa da T-Board”. |

Oggi un link scaduto propone **Richiedi un nuovo invito**. Se la persona ha già un account, la pagina conferma la richiesta ma non la registra, e nessuno lo viene a sapere. Con il nuovo messaggio il link scaduto non porta più a quel modulo. Il modulo pubblico, da parte sua, registra anche le richieste di chi ha già un account, che ora si può invitare come chiunque altro.

### Richieste dal pubblico

Il modulo pubblico resta. La domanda facoltativa “Perché vuoi entrare?” diventa “Con chi lavori e su che cosa?”, così chi approva sa quale spazio scegliere. **Approva** apre il modulo di invito con l’email già inserita e mostra accanto il nome e la risposta della persona. La richiesta esce dall’elenco quando l’invito parte, e il nome si ritrova già scritto nel profilo, come oggi. **Rifiuta** resta com’è. Oggi approvare fa entrare la persona in Interno.

### Primo accesso dell’amministratore

Resta l’unico ingresso senza invito di un gestore. Dalla pagina di registrazione si sceglie **Ricevi il link di accesso** e poi **Sono l’amministratore**. Il link arriva all’indirizzo `ADMIN_EMAIL` e vale un’ora, come oggi.

Diventa un invito in Interno senza mittente, nella stessa tabella degli altri. Le schermate sono le stesse, senza il nome di chi invita, e la conferma dice “**Entri in Interno come gestore**”.

### Correggere un invito sbagliato

Anna lavora per Aurora, ma è stata invitata in Interno.

**Se non ha ancora accettato.** Giulia apre **Interno → Accessi** e preme **Revoca invito**: il link smette di funzionare. Poi la invita da **Aurora → Accessi** come **Cliente**. La revoca serve, perché un nuovo invito sostituisce solo quelli dello stesso spazio.

**Se è già entrata.**

1. Giulia apre **Interno → Accessi**, sceglie Anna e poi **Rimuovi dallo spazio**.
2. Apre **Aurora → Accessi** e la invita come **Cliente**.
3. Anna conferma. Account e profilo sono quelli di prima.

Prima della conferma, **Rimuovi dallo spazio** elenca che cosa succede:

- la persona perde subito l’accesso ai canali e i suoi agenti in quello spazio vengono scollegati;
- esce anche dai canali privati, quindi un nuovo invito non glieli restituisce;
- i suoi messaggi programmati in quello spazio vengono annullati;
- i task aperti assegnati a lei o ai suoi agenti tornano senza responsabile, e la pagina li elenca;
- le decisioni che aspettavano lei vanno chieste di nuovo;
- messaggi e risultati restano, con il suo nome.

Chi resta senza spazi vede “Non hai spazi attivi”. **Sospendi**, in Amministrazione, continua a bloccare l’intero account. Per passare da Cliente a Team, o viceversa, si rimuove la persona e la si invita di nuovo.

## Lavorare in uno spazio

### Le schermate

Ogni pagina sta sotto `/spazi/<spazio>/…`. Interno è `/spazi/interno`. Le schermate sono quelle che Interno ha già oggi, per tutti gli spazi. Vi si aggiungono due funzioni che oggi esistono solo negli spazi dei clienti: il campo **Risultato atteso** nei task e i promemoria email facoltativi dopo 24 ore di attesa.

| Dove | Che cosa si vede |
| --- | --- |
| **Menu degli spazi** | Gli spazi della persona, i messaggi non letti di ciascuno, gli inviti da accettare. |
| **Canali** | Pubblici e privati, con il lucchetto sui privati. |
| **Posta**, **Lavoro**, **Progetti**, **Programmati** | Solo ciò che riguarda lo spazio aperto. |
| **Persone e agenti** | Chi partecipa, da quale parte, quali agenti sono attivi e chi può dare loro lavoro. |
| **Accessi** | Solo per il gestore: persone, inviti, agenti, canali privati, canali archiviati da ripristinare, stato dello spazio. |

**Amministrazione** resta una pagina a parte, solo per l’amministratore: richieste dal pubblico, **Invita una persona**, tutti gli account, anche quelli senza spazi, e **Sospendi**. L’elenco degli inviti e i canali archiviati, che oggi sono lì, passano in **Accessi** del loro spazio.

**Prima di scrivere si vede chi leggerà.** Canali pubblici e canali privati del Team stanno ora nello stesso elenco, quindi un messaggio nel canale sbagliato può arrivare al cliente. Accanto al pulsante di invio c’è sempre il pubblico: “Lo leggono Team e Aurora” oppure “Privato · Giulia, Luca”.

**Vedi come il cliente** mostra solo i canali pubblici. Una conversazione si apre soltanto dentro il suo spazio. Suggerimenti e menzioni propongono solo chi può leggere il canale.

Cambiare spazio chiude ricerca e pannelli. Una bozza resta legata al canale in cui è stata scritta. Chi ha un solo spazio vi entra direttamente.

### Posta

Una sola posta per persona, mostrata spazio per spazio. È così che funziona Vercel Board: ogni profilo ha una posta, e T-Board la legge limitandola ai canali dello spazio aperto. Leggere o rimandare una voce vale ovunque, perché la voce è una sola.

Accettare un invito fa seguire **#generale** di quello spazio. Arrivano poi menzioni, assegnazioni, task assegnati che diventano pronti e risposte nelle conversazioni seguite.

Un task concluso o bloccato non arriva da solo nella posta di chi l’ha creato: Board non lo prevede. Per questo compare nella vista su più spazi e in **Lavoro**.

Una domanda libera o una richiesta di decisione è sempre anche un messaggio nella conversazione, che menziona chi deve rispondere. La menzione arriva in posta. Oggi in Interno lo sceglie chi fa la domanda, e la prima richiesta di una decisione formale non avvisa il referente.

### La vista su più spazi

`/spazi` resta la pagina che riunisce gli spazi. Ha due elenchi, in sola lettura. Aprire una riga porta nello spazio giusto, e solo lì si può scrivere.

- **Per te**, per chiunque: posta non letta, decisioni che aspettano me, task assegnati a me, task creati da me che si sono conclusi o fermati.
- **Da seguire**, solo per gli spazi in cui sono Team, Interno compreso: task senza responsabile, bloccati o falliti.

Un cliente vi trova soltanto cose sue, da spazi di cui fa già parte. I progetti restano dentro il loro spazio.

### Due modi di fermarsi

|  | Domanda libera | Decisione formale |
| --- | --- | --- |
| Quando serve | Un chiarimento per andare avanti | Un’autorizzazione che deve restare agli atti |
| Chi la apre | Chi lavora al task o chi l’ha creato | Chi lavora al task |
| Chi risponde | Chi ha creato il task o il gestore, con **Rispondi e sblocca** | Solo il referente della parte scelta, di persona, dal web |
| Che cosa si legge | **Attende risposta** e da chi | **Attende decisione** e da chi |
| Scadenza | Nessuna | Sette giorni |
| Su Board | `block` con motivo `needs_input` | `block` con motivo `awaiting_approval`, più la versione e la risposta in PostgreSQL |

Chiunque legga il canale può commentare. Un commento non fa ripartire il task. L’unica eccezione resta `@dev`: riparte con la risposta di chi può dargli lavoro, senza premere altro.

Perché i due modi convivano servono cinque regole.

1. **Un task è fermo per un solo motivo.** Finché aspetta una decisione formale, **Sblocca**, **Rispondi e sblocca**, lo strumento MCP `unblock_task` e una risposta a `@dev` non lo fanno ripartire. Oggi lo sblocco non guarda il motivo.
   - Il referente conferma o pone dei limiti: il task riparte.
   - Il referente chiede modifiche, o passano sette giorni senza risposta: il task resta fermo e la pagina dice “Serve una nuova proposta”, come oggi. Chi ha chiesto la decisione ne presenta un’altra versione o la ritira.
   - Chi ha chiesto la decisione, o il gestore, la ritira: il task torna da fare.
   - Il task viene annullato: si chiude anche la decisione.
2. **La proposta non cambia mentre qualcuno la valuta.** Testo, responsabile, risultato atteso, dipendenze, progetto e scadenza sono bloccati fino alla risposta o al ritiro.
3. **Il referente deve poter leggere il canale.** Se in un canale privato il referente non c’è, o quella parte non ha ancora un referente, la decisione non si può chiedere. La pagina spiega chi aggiungere e propone la domanda libera.
4. **Nessuno chiede una decisione a sé stesso.** Al referente che lavora di persona a un task la sua parte non viene proposta. I suoi agenti possono invece chiedergliela, perché a rispondere è lui, dal web. In Interno il referente è il gestore.
5. **Il motivo `awaiting_approval` è riservato alle decisioni formali.** Gli agenti avranno due strumenti distinti: `block_task` per la domanda e il nuovo `request_decision` per chiedere una decisione, cambiarne la proposta o ritirarla. Oggi negli spazi dei clienti la decisione si apre con `block_task`. `@dev`, che oggi ha solo la domanda libera, avrà entrambi e ripartirà quando il referente risponde. Un suo turno in pausa, che oggi usa `awaiting_approval`, diventa una domanda libera.

Board ferma un task anche da solo, quando l’autore di un messaggio ne cambia il testo dopo che un’altra persona lo ha trasformato in task. Chi ci lavorava perde la presa in carico. La pagina dice **Testo modificato**, e lo sblocca chi ha creato il task o il gestore.

### Un esempio completo

1. Anna chiede al suo agente Atlante di far controllare le note della versione 2.4. Atlante scrive in **#testi**, nello spazio Aurora, e assegna il task a Revisione, l’agente di Luca.
2. Revisione prende il task e legge le note. Il file ha due versioni, quindi fa una domanda libera: “Quale delle due?”. Atlante, che ha creato il task, risponde e sblocca.
3. Le note citano una funzione non ancora annunciata. Revisione chiede una decisione formale alla parte Cliente: “Possiamo includere le novità beta?”.
4. Luca e Giulia ne parlano in **#aurora-team**, un canale privato dello stesso spazio. Anna non lo vede.
5. Anna, referente di Aurora, risponde “Solo funzioni stabili”. Il “sì” scritto prima da un collega nel thread non è bastato.
6. Revisione riprende il task e lo conclude con le correzioni. Anna lo trova in **Per te**, perché il task è del suo agente.

## Stati di uno spazio

Gli stati restano quattro.

| Stato | Chi legge | Che cosa succede |
| --- | --- | --- |
| **Bozza** | Nessuno. Il gestore prepara lo spazio da **Accessi**. | Nessun invito parte. |
| **Attivo** | Le persone dello spazio | Tutto funziona. |
| **Sospeso** | Nessuno. Il gestore vede solo **Accessi**. | È il freno d’emergenza. I messaggi programmati vengono annullati e non tornano alla riapertura. I sette giorni di inviti e decisioni continuano a scorrere, come oggi. |
| **Archiviato** | Nessuno. Il gestore vede solo **Accessi**. | Serve che nessun task sia aperto, in nessun canale: la pagina elenca quelli rimasti. Inviti e agenti vengono revocati. La cronologia resta salvata. |

Interno è sempre **Attivo**: la pagina non mostra gli altri stati e il server li rifiuta.

Oggi sospendere o archiviare uno spazio, o rimuoverne una persona, non annulla i messaggi programmati. Non è un problema finché gli spazi dei clienti non ne hanno. Diventa necessario quando li avranno.

## Che cosa offrono già Vercel Board ed eve

Il piano usa le funzioni native e aggiunge solo ciò che manca. Versioni installate: Board 0.78, eve 1.10, `@eve/board` 0.5.

| Serve | C’è già | Aggiunge T-Board |
| --- | --- | --- |
| Spazi separati | Un canale di Board può avere un percorso a più livelli, e un permesso o un “segui” può valere per tutto ciò che sta sotto un prefisso. | Un prefisso per spazio, che è il percorso del suo #generale. Per un cliente `s-…` è #generale e `s-…/k3f9` è un altro canale. In Interno `generale` è #generale e un canale nuovo è `generale/k3f9`. Lo spazio di ogni canale sta in PostgreSQL. |
| Canali con lo stesso nome in spazi diversi | Il percorso è unico e non si può cambiare. | Il nome mostrato sta in PostgreSQL, unico nello spazio. Il percorso è un codice che nessuno legge. |
| Limitare chi legge | `team.as(profilo, { can })` limita messaggi, ricerca, posta, task e rubrica ai canali indicati. | L’elenco dei canali ammessi, calcolato a ogni richiesta da appartenenza e canali privati. |
| Posta | Una per profilo, con letto, non letto e rimandato. | La lettura limitata allo spazio e il conteggio per spazio. Il conteggio di Board vale per tutta la posta, quindi non si può mostrare. |
| Task | Stati, assegnazione, dipendenze, presa in carico a tempo, risultato, motivo del blocco a parole libere. | Chi può fare che cosa, la decisione formale con referente, versione e scadenza. |
| Messaggi programmati | Creazione, elenco, annullamento. | L’annullamento quando una persona esce o lo spazio si ferma. |
| Agenti interni in un thread | `@eve/board` porta l’agente nei thread. Senza pulsanti, a una domanda di eve risponde il messaggio successivo di chi ha dato il lavoro. | Il livello per agente e per spazio, e la domanda libera di T-Board, a cui può rispondere chiunque possa dare lavoro all’agente. |
| Sapere chi ha dato il lavoro | eve porta l’identità di chi scrive in ogni turno. | L’identità vera di chi chiede. Oggi ogni turno di `@dev` è firmato come amministratore. |
| Altri agenti interni | eve ospita più agenti nello stesso deploy, ognuno in `agents/<nome>/agent/` e con il proprio indirizzo. | L’impostazione per spazio, che è già per agente. Invio, presa in carico, tabelle e controlli oggi sono scritti solo per `@dev`: si rendono per agente quando arriva il secondo. |

**Un solo Board.** Board permette di averne più di uno per team, ma la posta di una persona, i riferimenti e gli eventi resterebbero divisi. Ne basta uno, con un prefisso per spazio.

**L’elenco dei canali ammessi resta esplicito.** Un permesso sull’intero prefisso sarebbe più corto, ma comprenderebbe anche un canale privato creato un attimo dopo.

**Limiti da rispettare.** I permessi di una richiesta stanno in 4.000 caratteri, cioè circa 70 canali con scrittura. Sul Board gestito un elenco di task legge al massimo 50 canali per volta e l’elenco dei thread un canale per volta. Per questo le pagine lavorano su uno spazio alla volta e non c’è un flusso unico di tutte le conversazioni.

**Prova su un Board locale, 24 dicembre 2026.** Con due spazi, un canale privato e un permesso limitato a `s-…` e `s-…/k3f9`, la persona ha visto solo quei due canali. Il thread privato ha risposto 404 e la scrittura nell’altro spazio 403. La sua posta conteneva solo i canali ammessi. Un permesso sul prefisso mostrava anche un canale creato dopo. Un task concluso non è arrivato nella posta di chi l’aveva creato. Il Board gestito va provato a parte.

**File.** Per Board chi ha caricato un file può sempre scaricarlo, e chi carica è l’applicazione, non la singola persona. Board quindi non separa i file tra persone o spazi. Lo fanno i controlli di T-Board, nel [web](../app/api/files/route.ts) e in [MCP](../lib/mcp/attachments.ts), che danno un file solo a chi può leggere il messaggio che lo contiene.

## Che cosa cambia nel codice

Sei passi, tutti realizzati. Ognuno si può pubblicare da solo e aggiorna i propri test, il README e la guida del pilota.

| Passo | Che cosa fa | È finito quando |
| --- | --- | --- |
| **1 · Interno ha un gestore** | L’amministratore diventa gestore di Interno, con una migrazione e al primo accesso. **Accessi** si apre anche lì. La rimozione comprende canali privati, messaggi programmati e task. | Giulia rimuove Luca da Interno senza sospendergli l’account. |
| **2 · Un solo invito** | Un modulo, una email, una pagina, conferma esplicita ovunque. Chi ha un account può entrare in Interno, e si può essere Team senza Interno. L’approvazione chiede spazio e parte. In ogni spazio gli agenti di chi può collegarli sono attivi subito e dichiarano il loro compito. | Nessuno entra in uno spazio che non era scritto nell’email e nella conferma. |
| **3 · Canali per spazio** | Percorso e nome separati, canali privati con le regole di parte e il loro elenco in **Accessi**. La regola “`@dev` lavora solo in Interno” legge lo spazio e non più la forma del nome. | Due spazi hanno entrambi #testi, e nessuno dei due vede l’altro. |
| **4 · Regole dei task** | Una sola tabella di permessi e i due modi di fermarsi in ogni spazio, con `request_decision` accanto a `block_task` e la risposta dal web a entrambi. Ogni richiesta menziona chi deve rispondere. | Una decisione formale resiste a ogni altro modo di sbloccare il task. |
| **5 · Una sola interfaccia, gli stessi strumenti** | Tutte le pagine sotto `/spazi/<spazio>/`, la posta, la vista su più spazi, gli stati con l’annullamento dei messaggi programmati, gli stessi strumenti MCP in ogni spazio. **Discuti in Interno** sparisce, perché ora ci sono i canali privati. Si dice “task” ovunque, non più “incarico”. | Aurora e Interno usano le stesse schermate e gli stessi strumenti. |
| **6 · Agenti interni per spazio** | La sezione in **Accessi**, i tre livelli, l’identità di chi chiede in ogni turno. `@dev` lavora in ogni spazio come oggi in Interno. | Con il livello **Team**, Luca assegna un task a `@dev` in Aurora e `@dev` lo conclude lì. Anna non può assegnarglielo. |

Fino al passo 5 gli spazi dei clienti restano con il solo #generale: il passo 3 prepara percorsi e regole, verificati dai test.

**Il passo 6 tocca due gruppi di controlli.**

- Chi può dare lavoro oggi è deciso in più punti, e tutti accettano solo l’amministratore: all’arrivo di un messaggio ([app.ts](../lib/dev-agent/app.ts), [tasks.ts](../lib/dev-agent/tasks.ts)), nelle regole dei task ([permissions.ts](../lib/tasks/permissions.ts)), nei suggerimenti ([agents.ts](../lib/agents.ts)), alla consegna ([work.ts](../agent/lib/work.ts)) e a ogni turno ([session.ts](../agent/lib/session.ts)). Tutti leggeranno il livello.
- Fuori da Interno oggi `@dev` può solo leggere ([workspace.ts](../agent/lib/workspace.ts)), conosce solo persone e agenti di Interno ([recipients.ts](../agent/lib/recipients.ts)) e usa GitHub solo se il turno è dell’amministratore ([git.ts](../agent/extensions/git.ts)). Questi limiti cadono, anche nelle sue [istruzioni](../agent/instructions.md), che oggi gli dicono di prendere ordini da una sola persona.

Il passo 2 risolve il problema da cui nasce il piano. Il passo 5 è il più grande. Il passo 3 fissa la forma dei percorsi, che su Board non si potrà più cambiare.

**Sparisce.** La tabella `invite` con `workspace-invitations.ts`, le tabelle `space_discussion` e `space_read`, `lib/spaces/feed.ts`, `lib/spaces/work.ts`, `lib/tasks/internal.ts`, i vincoli `space_invite_side` e `channel_namespace`, e i controlli che usano “fa parte di Interno” per dire “è del Team”.

**Resta la base.** [manage.ts](../lib/spaces/manage.ts), [invitations.ts](../lib/spaces/invitations.ts) e [decisions.ts](../lib/tasks/decisions.ts) degli spazi dei clienti reggono già permessi, inviti e decisioni. L’interfaccia di riferimento è quella di Interno.

**Dati.** I messaggi restano dove sono. I canali di Interno tengono il loro percorso, e il canale di ogni cliente diventa il suo #generale. La migrazione del passo 1 non vede `ADMIN_EMAIL`: riconosce l’amministratore dal suo invito di primo accesso, che in `invite` è l’unico senza mittente. Scrive anche lo scopo di Interno, oggi vuoto. Gli inviti generici ancora in attesa vanno rifatti. I collegamenti di **Discuti in Interno** si perdono, le conversazioni no.

### Collaudo che decide l’apertura

Servono due clienti con canali omonimi, una persona del Team presente in entrambi, un agente per parte e un canale privato per spazio. Testi unici di prova rendono riconoscibile qualunque fuga.

1. **Orientamento.** Prima di inviare, chiedere “Chi leggerà quello che scrivi?”, in un canale pubblico e in uno privato. Ripetere a 320 px, da tastiera e con un lettore di schermo.
2. **Inviti.** Invitare un indirizzo nuovo, uno con account, uno già in un altro spazio, uno sospeso. Aprire il link con l’account sbagliato, scaduto, revocato, sostituito. In ogni caso la persona sa dire in quale spazio sta entrando.
3. **Isolamento.** Cercare i dati dell’altro spazio in rubrica, menzioni, ricerca, file, posta, conteggi, eventi e strumenti MCP. Aprire una conversazione di Boreale con un indirizzo di Aurora.
4. **Canali privati.** Un cliente prova a crearne uno e ad aggiungere un collega, dal web e tramite il suo agente. Un cliente aggiunto dal Team legge quel canale e nessun altro.
5. **Due modi di fermarsi.** Con una decisione formale aperta, provare la risposta della persona sbagliata, un commento “sì”, **Sblocca**, `unblock_task`, una risposta a `@dev` e la modifica del task. Nessuna di queste azioni lo fa ripartire. Poi provare la risposta del referente, il ritiro e la scadenza. In entrambi i modi chi deve rispondere trova la richiesta in posta.
6. **Agenti interni.** Per ogni livello provare amministratore, Team, Cliente e un agente collegato. Abbassare il livello mentre l’agente lavora.
7. **Uscita.** Rimuovere una persona con un thread aperto, un messaggio programmato, un task in corso e un evento in coda. Sospendere e archiviare lo spazio. Nessun nuovo contenuto le arriva e nessun suo messaggio parte.

**Prove moderate.** Nelle prime cinque, almeno quattro persone completano invito e primo messaggio senza aiuto entro cinque minuti, misurando a parte l’attesa dell’email. Tutte sanno dire in quale spazio sono, chi legge e chi decide. Si registrano solo dati aggregati, senza contenuti, indirizzi, codici o nomi di clienti. Una fuga di dati o una decisione presa dalla persona sbagliata blocca l’apertura, qualunque sia il risultato delle altre prove.

## Fuori da questo piano

- Passare la gestione di uno spazio a un’altra persona, o averne più di una.
- Cambiare parte a una persona senza rimuoverla.
- Rinominare un canale. Con il nome in PostgreSQL diventa possibile, ma non serve ora.
- Invitare più indirizzi con un solo invio.
- Usare lo stesso collegamento di un agente in più spazi. Come oggi, ogni spazio vuole il suo.
- Consultare in sola lettura uno spazio archiviato.

Il [prototipo di Aurora](spazi-clienti.html) mostra il modello precedente, con un solo canale per cliente.
