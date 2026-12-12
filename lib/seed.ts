import 'server-only'
import { team } from './board'
import { HOME_CHANNEL } from './channels/policy'
import { boardChannelExists } from './channels/directory'
import { SYSTEM_HANDLE } from './agents'

const globalForSeed = globalThis as unknown as { seeded?: Promise<void> }

const WELCOME_TEXT = 'Benvenuti in Bacheca.'

async function seed() {
  if (await boardChannelExists(HOME_CHANNEL)) return
  await team.as(SYSTEM_HANDLE).post(HOME_CHANNEL, { id: 'seed-welcome', text: WELCOME_TEXT })
}

export function ensureSeeded(): Promise<void> {
  globalForSeed.seeded ??= seed().catch((error) => {
    globalForSeed.seeded = undefined
    console.error('[bacheca] seed failed:', error)
  })
  return globalForSeed.seeded
}
