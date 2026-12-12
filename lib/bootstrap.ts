import 'server-only'
import { boardChannelExists, team } from './board'
import { SYSTEM_HANDLE } from './agents'
import { HOME_CHANNEL } from './channels/policy'

// Bacheca's Board starts with a welcome post in the home channel, then each profile
// introduces itself on it. Both steps are idempotent: a failure is retried on the next call.

const hot = globalThis as typeof globalThis & { seeded?: Promise<void> }

async function seed() {
  if (await boardChannelExists(HOME_CHANNEL)) return
  await team.as(SYSTEM_HANDLE).post(HOME_CHANNEL, { id: 'seed-welcome', text: 'Benvenuti in Bacheca.' })
}

export function ensureSeeded(): Promise<void> {
  hot.seeded ??= seed().catch((error: unknown) => {
    hot.seeded = undefined
    throw error
  })
  return hot.seeded
}

// Board learns a profile on its first write. Unsetting a label the app never sets records
// actor.seen without posting a message or changing the anchor's labels or revision.
export async function ensureBoardActor(name: string, opts: { avatar?: string } = {}): Promise<void> {
  const as = opts.avatar ? team.as({ name, avatar: opts.avatar }) : team.as(name)
  const me = await as.me()
  const { actors: [known] } = await team.actors({ id: [me.actor] })
  if (known && (!opts.avatar || known.avatar === opts.avatar)) return

  await ensureSeeded()
  const { messages } = await team.channel(HOME_CHANNEL).messages({ limit: 20 })
  const anchor = messages.findLast((message) => !message.deleted && !message.task)
  if (!anchor) throw new Error(`no message in #${HOME_CHANNEL} to introduce ${name} with`)
  await as.label(anchor.id, { unset: ['bacheca-actor-seen'] })
}
