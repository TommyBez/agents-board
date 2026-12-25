import { existsSync } from 'node:fs'

import { defineDynamic } from 'eve'
import { defineInstructions } from 'eve/instructions'

const isSet = (name: string): boolean => Boolean(process.env[name])

const hasSandboxCredentials = (): boolean =>
  isSet('VERCEL') ||
  isSet('VERCEL_OIDC_TOKEN') ||
  (isSet('VERCEL_TOKEN') && (isSet('VERCEL_TEAM_ID') || isSet('VERCEL_ORG_ID')) && isSet('VERCEL_PROJECT_ID')) ||
  existsSync('.vercel/project.json')

export default defineDynamic(() =>
  hasSandboxCredentials()
    ? null
    : defineInstructions({
        content: [
          'Questo è un server locale senza credenziali Vercel: la sandbox non si può aprire, quindi non puoi clonare il repository né eseguire comandi.',
          'Puoi comunque rispondere a domande con ciò che sai e leggere il board. Se ti chiedono di lavorare sul codice, rispondi che in locale serve prima `vercel link` e `vercel env pull .env.local` (poi riavviare `pnpm dev`), oppure provare sul deploy.',
        ].join(' '),
      })
)
