import { defineSkill } from 'eve/skills'

import { BASE_BRANCH, FORBIDDEN_DIRECTORIES, publicationBranch, REPOSITORY_SLUG, WORKDIR } from '../../lib/dev-agent/repository'

const forbidden = FORBIDDEN_DIRECTORIES.map((directory) => `\`${directory}\``).join(', ')

export default defineSkill({
  description: `Come lavorare sul repository di T-Board (${REPOSITORY_SLUG}) nella sandbox — clonare, installare, verificare, pubblicare una pull request in bozza. Usala prima di leggere o modificare il codice.`,
  content: `# Lavorare su ${REPOSITORY_SLUG}

## Preparare la sandbox

1. Chiama lo strumento \`sync_repository\`: clona il repository in \`${WORKDIR}/\` la prima volta e, se \`${WORKDIR}/\` esiste già, aggiorna \`origin/${BASE_BRANCH}\`. Non usare \`git clone\` o \`git fetch\` dalla shell: lì git non ha credenziali.
2. \`npm install -g pnpm\` (una volta), poi \`cd ${WORKDIR} && pnpm install --frozen-lockfile\`.
3. Leggi \`AGENTS.md\` del repository prima di toccare il codice: contiene le convenzioni, dove sta ogni cosa e come si aggiunge una migrazione.

## Verificare

Esegui dalla cartella \`${WORKDIR}/\`:

- \`pnpm lint\`
- \`pnpm exec tsc --noEmit\`
- \`pnpm test\` (richiede PostgreSQL: se nella sandbox manca, i test si fermano con un messaggio che lo dice)

Non usare \`pnpm build\`: applica anche le migrazioni al database. Riporta i comandi eseguiti e l'esito, anche quando falliscono o non possono partire.

Per un errore, riproducilo prima di correggerlo e conserva il comando con il suo esito: dopo la correzione rilancia lo stesso comando.

## Pubblicare

Non serve committare né fare push: lavora nei file di \`${WORKDIR}/\` e lascia le modifiche lì.

1. \`prepare_pull_request\` con un titolo specifico e il corpo (perché, approccio, verifiche con l'esito e, per un errore, lo stesso comando prima e dopo la correzione): copia le modifiche di \`${WORKDIR}/\` rispetto a \`origin/${BASE_BRANCH}\` in una pubblicazione sul server e restituisce \`publication\`, i file e il link \`review\` alla pagina in cui l'amministratore legge il diff. Se un file non è ammesso (${forbidden}, link simbolici, file troppo grandi), sistemalo e riprova. Se dopo cambi ancora i file, rifallo.
2. \`publish_pull_request\` con quella \`publication\`: pubblica i file salvati (non quelli della sandbox) su un nuovo branch \`${publicationBranch('<publication>')}\` e apre una pull request in bozza. L'amministratore approva nel thread. Sulla bozza GitHub Actions esegue da solo lint, tipi, test e prove nel browser.
3. Scrivi nel thread il link della PR in una riga.

Il merge lo fa l'amministratore, dopo la revisione.`,
})
