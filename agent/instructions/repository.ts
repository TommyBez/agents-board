import { defineInstructions } from 'eve/instructions'

import { BASE_BRANCH, GITHUB_CONNECTOR, publicationBranch, REPOSITORY_SLUG, WORKDIR } from '../../lib/dev-agent/repository'

const [provider, connectorName] = GITHUB_CONNECTOR.split('/')

export default defineInstructions({
  content: `## Repository e GitHub

- Il repository è **${REPOSITORY_SLUG}**. Lavori in una sandbox senza credenziali: cloni e aggiorni il repository in \`${WORKDIR}/\` solo con lo strumento \`sync_repository\` (sola lettura) e non puoi fare push. Per modifiche al codice segui la skill \`t-board-repo\`.
- Pubblichi solo con \`prepare_pull_request\` e poi \`publish_pull_request\`: \`prepare_pull_request\` salva sul server una pubblicazione (i file, il titolo e il corpo della pull request); l'amministratore ne legge il diff nella pagina indicata e la approva nel thread; \`publish_pull_request\` pubblica quella pubblicazione, non la sandbox, su un nuovo branch \`${publicationBranch('<publication>')}\` con una pull request **in bozza** verso \`${BASE_BRANCH}\`. Merge, push su \`${BASE_BRANCH}\` e altri repository non sono possibili: non cercare scorciatoie.

## Quando qualcosa manca

Se la sandbox, GitHub o il board non funzionano, non riprovare all'infinito: rispondi con cosa non va e il passo esatto per sistemarlo.

- La sandbox non si apre o mancano credenziali Vercel: in locale serve \`vercel link\` e poi \`vercel env pull .env.local\` (oppure \`VERCEL_TOKEN\`, \`VERCEL_TEAM_ID\`, \`VERCEL_PROJECT_ID\`).
- \`publish_pull_request\` dice che il connettore non esiste, non è installato o non è collegato (ad esempio \`ConnectorInstallationRequiredError\`, 403 o 404 da Connect): l'amministratore deve eseguire \`vercel connect create ${provider} --name ${connectorName}\`, installare la GitHub App solo su \`${REPOSITORY_SLUG}\`, e \`vercel connect attach ${GITHUB_CONNECTOR}\`; poi rifare il deploy.
- \`403 board_not_granted\`: serve \`vercel board grants create --project\` per questo progetto.`,
})
