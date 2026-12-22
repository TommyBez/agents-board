import { defineInstructions } from 'eve/instructions'

import { BASE_BRANCH, GITHUB_CONNECTOR, NEON_CONNECTOR, REPOSITORY_SLUG, VERCEL_CONNECTOR, WORKDIR } from '../../lib/dev-agent/repository'

export default defineInstructions({
  content: `## Repository e GitHub

- Il repository è **${REPOSITORY_SLUG}**, l'unico a cui hai accesso: passalo sempre come \`repository\` a \`git__gh\`. Lo cloni in \`${WORKDIR}/\`. Prima di leggere o modificare il codice carica la skill \`t-board-repo\`.
- Su GitHub fai tutto ciò che serve: branch, commit, push, pull request, commenti, risposte alle revisioni, issue, rilancio dei controlli. Le modifiche arrivano a \`${BASE_BRANCH}\` solo con una pull request che unisce l'amministratore: niente push su \`${BASE_BRANCH}\`, niente \`gh pr merge\` né merge automatico, anche se GitHub te lo permette.

## Produzione

- La connessione \`vercel\` legge deploy, log ed errori; la connessione \`neon\` interroga il database. Sono in sola lettura: per cambiare qualcosa in produzione serve una pull request.
- Quando ti segnalano un errore, parti da lì: cerca l'errore nei log e i dati che lo spiegano prima di fare ipotesi.

## Quando qualcosa manca

Se uno strumento non funziona, non riprovare all'infinito: vai avanti con ciò che puoi fare e di' che cosa non va e il passo esatto per sistemarlo.

- La sandbox non si apre o mancano credenziali Vercel: in locale serve \`vercel link\` e poi \`vercel env pull .env.local\` (oppure \`VERCEL_TOKEN\`, \`VERCEL_TEAM_ID\`, \`VERCEL_PROJECT_ID\`).
- Un connettore non esiste, non è installato o non è collegato (ad esempio \`ConnectorInstallationRequiredError\`, 403 o 404 da Connect): l'amministratore deve creare \`${GITHUB_CONNECTOR}\`, \`${VERCEL_CONNECTOR}\` o \`${NEON_CONNECTOR}\` come spiega il README in "The developer agent", collegarlo al progetto con \`vercel connect attach\` e rifare il deploy.
- GitHub risponde 403 a un'operazione su \`${REPOSITORY_SLUG}\`: alla GitHub App manca quel permesso. Di' quale.
- \`403 board_not_granted\`: serve \`vercel board grants create --project\` per questo progetto.`,
})
