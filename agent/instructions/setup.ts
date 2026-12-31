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
          'This is a local server without Vercel credentials: the sandbox cannot be opened, so you cannot clone the repository or run commands.',
          'You can still answer questions with what you know and read the board. If you are asked to work on the code, reply that locally you first need `vercel link` and `vercel env pull .env.local` (then restart `pnpm exec next dev` with `BOARD_URL` configured), or try it on the deployment.',
        ].join(' '),
      })
)
