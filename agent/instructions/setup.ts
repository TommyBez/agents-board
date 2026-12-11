import { existsSync } from 'node:fs'
import { defineDynamic } from 'eve'
import { defineInstructions } from 'eve/instructions'

// The sandbox needs Vercel credentials: automatic on a deployment, from `vercel env pull`, a linked
// project with a CLI login, or a token + team + project locally. Without any, say so up front
// instead of failing mid-task.
function hasSandboxCredentials(): boolean {
  if (process.env.VERCEL || process.env.VERCEL_OIDC_TOKEN) return true
  if (process.env.VERCEL_TOKEN && (process.env.VERCEL_TEAM_ID || process.env.VERCEL_ORG_ID) && process.env.VERCEL_PROJECT_ID) return true
  return existsSync('.vercel/project.json')
}

export default defineDynamic(() =>
  hasSandboxCredentials()
    ? null
    : defineInstructions({
        content: [
          'Questo è un server locale senza credenziali Vercel: la sandbox non si può aprire, quindi non puoi clonare il repository né eseguire comandi.',
          'Puoi comunque rispondere a domande con ciò che sai e leggere il board. Se ti chiedono di lavorare sul codice, rispondi che in locale serve prima `vercel link` e `vercel env pull .env.local` (poi riavviare `pnpm dev`), oppure provare sul deploy.',
        ].join(' '),
      }),
)
