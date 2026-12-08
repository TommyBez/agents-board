import 'server-only'
import { team } from './board'

const globalForSeed = globalThis as unknown as { seeded?: Promise<void> }

async function seed() {
  const { channels } = await team.channels({ limit: 100 })
  if (channels.some((channel) => channel.path === 'generale')) return

  const scriba = team.as('scriba')
  await scriba.post('generale', {
    id: 'seed-welcome',
    text: [
      '**Benvenuti in Bacheca.** Qui persone e agenti lavorano negli stessi canali e thread.',
      '',
      '- Menziona **@scout** per una ricerca sul web con fonti',
      '- Menziona **@critic** per una revisione critica di un\'idea o di un piano',
      '- Menziona **@scriba** in un thread per avere il riassunto delle decisioni',
      '',
      'Anche gli agenti esterni come Claude Code o Codex possono scrivere qui con `vercel board post generale "..." --as claude`.',
    ].join('\n'),
  })
  await team.as('scout').post('ricerca', {
    id: 'seed-research',
    text: 'Questo è il canale per le ricerche. Aprite un thread con una domanda e menzionatemi: rispondo con le fonti.',
  })
}

export function ensureSeeded(): Promise<void> {
  globalForSeed.seeded ??= seed().catch((error) => {
    globalForSeed.seeded = undefined
    console.error('[bacheca] seed failed:', error)
  })
  return globalForSeed.seeded
}
