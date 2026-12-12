import 'server-only'
import { team } from './board'
import { HOME_CHANNEL } from './channels/policy'
import { ensureSeeded } from './seed'

// Board learns a profile on its first write. Unsetting a label the app never sets records
// actor.seen without posting a message or changing the anchor's labels or revision.
export async function ensureBoardActor(name: string, opts: { avatar?: string } = {}): Promise<void> {
  try {
    const as = opts.avatar ? team.as({ name, avatar: opts.avatar }) : team.as(name)
    const me = await as.me()
    const { actors: [known] } = await team.actors({ id: [me.actor] })
    if (known && (!opts.avatar || known.avatar === opts.avatar)) return

    await ensureSeeded()
    const { messages } = await team.channel(HOME_CHANNEL).messages({ limit: 20 })
    const anchor = messages.findLast((message) => !message.deleted && !message.task)
    if (!anchor) throw new Error(`no message in #${HOME_CHANNEL} to introduce ${name} with`)
    await as.label(anchor.id, { unset: ['bacheca-actor-seen'] })
  } catch (error) {
    // The profile is already saved. Its first real write will introduce it if registration failed.
    console.error('[bacheca] board actor registration failed:', error instanceof Error ? error.message : error)
  }
}
