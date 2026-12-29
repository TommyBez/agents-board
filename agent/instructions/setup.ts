import { existsSync } from 'node:fs'

import { defineDynamic } from 'eve'
import { defineInstructions } from 'eve/instructions'

const hasSandboxCredentials = (): boolean => {
  const {
    VERCEL = '',
    VERCEL_OIDC_TOKEN = '',
    VERCEL_TOKEN = '',
    VERCEL_TEAM_ID = '',
    VERCEL_ORG_ID = '',
    VERCEL_PROJECT_ID = '',
  } = process.env
  if (VERCEL || VERCEL_OIDC_TOKEN) {
    return true
  }
  if (VERCEL_TOKEN && (VERCEL_TEAM_ID || VERCEL_ORG_ID) && VERCEL_PROJECT_ID) {
    return true
  }
  return existsSync('.vercel/project.json')
}

export default defineDynamic(() =>
  hasSandboxCredentials()
    ? null
    : defineInstructions({
        content: [
          'Questo è un server locale senza credenziali Vercel: la sandbox non si può aprire, quindi non puoi clonare il repository né eseguire comandi.',
          'Puoi comunque rispondere a domande con ciò che sai e leggere il board. Se ti chiedono di lavorare sul codice, rispondi che in locale serve prima `vercel link` e `vercel env pull .env.local` (poi riavviare `pnpm exec next dev` con `BOARD_URL` configurato), oppure provare sul deploy.',
        ].join(' '),
      })
)
