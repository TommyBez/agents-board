import 'server-only'
import type { MessageView } from '@vercel/board'
import { team } from './board'
import { SYSTEM_HANDLE } from './agents'
import { isBoardNotFound } from './channel-access'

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

// Boards seeded before the agents scout, critic and scriba were removed still show their messages,
// which tell people to mention agents that no longer answer. Each is replaced once: deleted when no
// one replied (the welcome is posted again by the app), otherwise rewritten in place so the replies
// keep their context.
const LEGACY_SEEDS = [
  { profile: 'scriba', id: 'seed-welcome', text: WELCOME_TEXT, repost: true },
  { profile: 'scout', id: 'seed-research', text: 'Questo è il canale per le ricerche: apri un thread per ogni domanda.', repost: false },
] as const

async function postWelcome() {
  await team.as(SYSTEM_HANDLE).post(WELCOME.channel, { id: WELCOME.id, text: WELCOME_TEXT })
}

async function legacyPost(profile: string, id: string): Promise<MessageView | null> {
  try {
    const message = await team.as(profile).posted(id)
    return message.deleted ? null : message
  } catch (error) {
    if (isBoardNotFound(error)) return null
    throw error
  }
}

async function retireLegacySeeds() {
  for (const legacy of LEGACY_SEEDS) {
    const message = await legacyPost(legacy.profile, legacy.id)
    if (!message || message.text === legacy.text) continue
    const { replies } = await team.thread(message.id, { limit: 1 })
    const author = team.as(legacy.profile)
    if (replies.length === 0) {
      await author.delete(message.id)
      if (legacy.repost) await postWelcome()
    } else {
      await author.edit(message.id, legacy.text)
    }
  }
}

async function seed() {
  const { channels } = await team.channels({ prefix: WELCOME.channel, limit: 500 })
  if (!channels.some((channel) => channel.path === WELCOME.channel)) await postWelcome()
  await retireLegacySeeds()
}

export function ensureSeeded(): Promise<void> {
  globalForSeed.seeded ??= seed().catch((error) => {
    globalForSeed.seeded = undefined
    console.error('[bacheca] seed failed:', error)
  })
  return globalForSeed.seeded
}
