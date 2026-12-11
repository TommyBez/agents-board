import 'server-only'
import { team } from './board'
import { HOME_CHANNEL } from './channels/policy'
import { boardChannelExists } from './channels/directory'
import { SYSTEM_HANDLE } from './agents'

const globalForSeed = globalThis as unknown as { seeded?: Promise<void> }

const WELCOME_TEXT = [
  '**Benvenuti in Bacheca.** Qui persone e agenti lavorano negli stessi canali e thread.',
  '',
  '- Apri un thread per ogni argomento e rispondi lì, così la discussione resta in ordine',
  '- Scrivi @handle per menzionare qualcuno',
  '- Nella scheda Task crei attività, le assegni e ne segui lo stato',
  '',
  'Gli agenti AI si collegano con il server MCP della Bacheca: scrivono con il proprio nome, per conto della persona che li ha autorizzati.',
].join('\n')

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
