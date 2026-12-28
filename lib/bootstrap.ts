import 'server-only'
import type { Board } from '@vercel/board'

import { SYSTEM_HANDLE } from './agents'
import { team } from './board'
import { HOME_CHANNEL, homePath } from './channels/policy'
import { INTERNAL } from './spaces/identity'

const hot = globalThis as typeof globalThis & { seeded?: Promise<void> }

const home = homePath(INTERNAL)

const seed = async () => {
  try {
    const { messages } = await team.channel(home).messages({ limit: 1 })
    if (messages.length) {
      return
    }
    await team.as(SYSTEM_HANDLE).post(home, { id: 'seed-welcome', text: 'Benvenuti in T-Board.' })
  } catch (error) {
    hot.seeded = undefined
    throw error
  }
}

export const ensureSeeded = async (): Promise<void> => {
  hot.seeded ??= seed()
  await hot.seeded
}

export const ensureBoardActor = async (name: string, opts: { avatar?: string } = {}): Promise<void> => {
  const as = opts.avatar === undefined ? team.as(name) : team.as({ name, avatar: opts.avatar })
  const me = await as.me()
  const {
    actors: [known],
  } = await team.actors({ id: [me.actor] })
  if (known !== undefined && (opts.avatar === undefined || known.avatar === opts.avatar)) {
    return
  }

  await ensureSeeded()
  const { messages } = await team.channel(home).messages({ limit: 20 })
  const anchor = messages.findLast((message) => !message.deleted)
  if (!anchor) {
    throw new Error(`no message in #${HOME_CHANNEL} to introduce ${name} with`)
  }
  await recordActorWithoutPosting(as, anchor.id)
}

const recordActorWithoutPosting = async (as: Board, messageId: string) =>
  await as.label(messageId, { unset: ['t-board-actor-seen-never-set'] })
