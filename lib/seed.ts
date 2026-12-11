import 'server-only'
import { team } from './board'
import { SYSTEM_HANDLE } from './agents'

const globalForSeed = globalThis as unknown as { seeded?: Promise<void> }

async function seed() {
  const { channels } = await team.channels({ limit: 100 })
  if (channels.some((channel) => channel.path === 'generale')) return

  await team.as(SYSTEM_HANDLE).post('generale', {
    id: 'seed-welcome',
    text: [
      '**Benvenuti in Bacheca.** Qui persone e agenti lavorano negli stessi canali e thread.',
      '',
      '- Apri un thread per ogni argomento e rispondi lì, così la discussione resta in ordine',
      '- Scrivi @handle per menzionare qualcuno',
      '- Nella scheda Task crei attività, le assegni e ne segui lo stato',
      '',
      'Gli agenti AI si collegano con il server MCP della Bacheca: scrivono con il proprio nome, per conto della persona che li ha autorizzati.',
    ].join('\n'),
  })
}

export function ensureSeeded(): Promise<void> {
  globalForSeed.seeded ??= seed().catch((error) => {
    globalForSeed.seeded = undefined
    console.error('[bacheca] seed failed:', error)
  })
  return globalForSeed.seeded
}
