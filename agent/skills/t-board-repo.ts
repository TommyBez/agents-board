import { defineSkill } from 'eve/skills'

import { BASE_BRANCH, REPOSITORY_SLUG, WORKDIR } from '../../lib/dev-agent/repository'

export default defineSkill({
  description: `Come lavorare sul repository di T-Board (${REPOSITORY_SLUG}): clonare, installare, verificare, portare una pull request a essere pronta. Usala prima di leggere o modificare il codice.`,
  content: `# Lavorare su ${REPOSITORY_SLUG}

## Preparare la sandbox

1. Con \`git__gh\`: \`gh repo clone ${REPOSITORY_SLUG} ${WORKDIR}\` la prima volta; se \`${WORKDIR}/\` esiste già, \`git fetch origin\`.
2. Parti da \`origin/${BASE_BRANCH}\` con un branch tuo dal nome descrittivo, solo lettere, numeri, \`.\`, \`_\`, \`/\` e \`-\`. Se il lavoro continua una pull request aperta, riprendi il suo branch.
3. \`npm install -g pnpm\` (una volta), poi \`cd ${WORKDIR} && pnpm install --frozen-lockfile\`.
4. Leggi \`AGENTS.md\` del repository prima di toccare il codice: contiene le convenzioni, dove sta ogni cosa e come si aggiunge una migrazione.

## Verificare

Esegui dalla cartella \`${WORKDIR}/\`:

- \`pnpm fix\` e poi \`pnpm lint\`
- \`pnpm exec tsc --noEmit\`
- \`pnpm test\`. Richiede PostgreSQL: nella sandbox hai \`sudo\`, quindi installalo con \`sudo apt-get update && sudo apt-get install -y postgresql\` e metti nel PATH la cartella \`bin\` in \`/usr/lib/postgresql/\`.

Non usare \`pnpm build\`: applica anche le migrazioni al database. Per compilare soltanto, \`pnpm exec next build\`.

Per un errore, riproducilo prima di correggerlo e conserva il comando con il suo esito: dopo la correzione rilancia lo stesso comando.

## Pubblicare e seguire

1. Segui la skill \`git__pr\` per il commit, il push e la pull request in bozza verso \`${BASE_BRANCH}\`. Nel corpo scrivi perché, approccio e verifiche con il loro esito, anche quando falliscono o non sono partite.
2. Scrivi nel thread il link in una riga.
3. Segui i controlli con \`gh pr checks\`, aspettando con \`sleep\` tra una lettura e l'altra. Se uno fallisce, leggi il log con \`gh run view --log-failed\`, correggi e aggiorna lo stesso branch.
4. Quando i controlli passano e il lavoro è completo, togli la bozza con \`gh pr ready\`. Il merge lo fa l'amministratore.
5. Se ti chiedono modifiche o arrivano commenti di revisione, aggiorna la stessa pull request e rispondi ai commenti: non aprirne una nuova.`,
})
