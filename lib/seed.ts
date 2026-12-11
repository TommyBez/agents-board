import 'server-only'
import { team } from './board'
import { SYSTEM_HANDLE } from './agents'

const globalForSeed = globalThis as unknown as { seeded?: Promise<void> }

const WELCOME = { channel: 'generale', id: 'seed-welcome' } as const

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
  const { channels } = await team.channels({ prefix: WELCOME.channel, limit: 500 })
  if (channels.some((channel) => channel.path === WELCOME.channel)) return
  await team.as(SYSTEM_HANDLE).post(WELCOME.channel, { id: WELCOME.id, text: WELCOME_TEXT })
}

export function ensureSeeded(): Promise<void> {
  globalForSeed.seeded ??= seed().catch((error) => {
    globalForSeed.seeded = undefined
    console.error('[bacheca] seed failed:', error)
  })
  return globalForSeed.seeded
}
