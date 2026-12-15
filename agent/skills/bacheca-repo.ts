import { defineSkill } from 'eve/skills'
import { BASE_BRANCH, FORBIDDEN_DIRECTORIES, publicationBranch, REPOSITORY_SLUG, WORKDIR } from '../../lib/dev-agent/repository'

const forbidden = FORBIDDEN_DIRECTORIES.map((directory) => `\`${directory}\``).join(', ')

export default defineSkill({
  description: `Come lavorare sul repository di Bacheca (${REPOSITORY_SLUG}) nella sandbox — clonare, installare, verificare, pubblicare una pull request in bozza. Usala prima di leggere o modificare il codice.`,
  content: `# Lavorare su ${REPOSITORY_SLUG}

## Preparare la sandbox

1. Chiama lo strumento \`sync_repository\`: clona il repository in \`${WORKDIR}/\` la prima volta e, se \`${WORKDIR}/\` esiste già, aggiorna \`origin/${BASE_BRANCH}\`. Non usare \`git clone\` o \`git fetch\` dalla shell: lì git non ha credenziali.
2. \`npm install -g pnpm\` (una volta), poi \`cd ${WORKDIR} && pnpm install --frozen-lockfile\`.
3. Leggi \`AGENTS.md\` del repository, se c'è, prima di toccare il codice. Per Next.js leggi la documentazione in \`node_modules/next/dist/docs/\`.

## Convenzioni del progetto

- TypeScript, niente punto e virgola, apici singoli, indentazione a 2 spazi.
- Moduli piccoli; testi dell'interfaccia in italiano.
- Commenti solo per fatti esterni al repository (servizi, librerie, standard, limiti di piattaforma, invarianti di sicurezza o concorrenza); niente commenti che ripetono il codice.
- Nessuna compatibilità con dati o versioni precedenti.
- Le server action non lanciano mai eccezioni: restituiscono \`{ ok, error? }\` con un messaggio in italiano.
- I test unitari sono \`node:test\` in file \`*.test.mjs\` accanto al modulo (\`node --test percorso/file.test.mjs\`).

## Verificare

Esegui almeno, dalla cartella \`${WORKDIR}/\`:

- \`pnpm exec tsc --noEmit\`
- i test \`node --test\` dei moduli toccati
- \`pnpm build\` quando cambi pagine, route o configurazione (può fallire per variabili d'ambiente assenti nella sandbox: in quel caso riportalo, non inventare valori)

Riporta i comandi eseguiti e l'esito, anche quando falliscono.

## Pubblicare

Non serve committare né fare push: lavora nei file di \`${WORKDIR}/\` e lascia le modifiche lì.

1. \`prepare_pull_request\` con un titolo specifico e il corpo (perché, approccio, verifiche con l'esito): copia le modifiche di \`${WORKDIR}/\` rispetto a \`origin/${BASE_BRANCH}\` in una pubblicazione sul server e restituisce \`publication\`, i file e il link \`review\` alla pagina in cui l'amministratore legge il diff. Se un file non è ammesso (${forbidden}, link simbolici, file troppo grandi), sistemalo e riprova. Se dopo cambi ancora i file, rifallo.
2. \`publish_pull_request\` con quella \`publication\`: pubblica i file salvati (non quelli della sandbox) su un nuovo branch \`${publicationBranch('<publication>')}\` e apre una pull request in bozza. L'amministratore approva nel thread.
3. Scrivi nel thread il link della PR in una riga.

Il merge lo fa l'amministratore, dopo la revisione.`,
})
