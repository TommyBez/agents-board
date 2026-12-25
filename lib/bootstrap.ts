import 'server-only'
import { SYSTEM_HANDLE } from './agents'
import { boardChannelExists, team } from './board'
import { HOME_CHANNEL } from './channels/policy'

let seeded = false

export const ensureSeeded = async (): Promise<void> => {
  if (!seeded && !(await boardChannelExists(HOME_CHANNEL))) {
    await team.as(SYSTEM_HANDLE).post(HOME_CHANNEL, { id: 'seed-welcome', text: 'Benvenuti in T-Board.' })
  }
  seeded = true
}

export const ensureBoardActor = async (name: string, { avatar }: { avatar?: string } = {}): Promise<void> => {
  const as = team.as({ name, avatar })
  const me = await as.me()
  const { actors } = await team.actors({ id: [me.actor] })
  const known = actors.at(0)
  if (known !== undefined && (avatar === undefined || known.avatar === avatar)) {
    return
  }

  await ensureSeeded()
  const { messages } = await team.channel(HOME_CHANNEL).messages({ limit: 20 })
  const anchor = messages.findLast((message) => !message.deleted)
  if (!anchor) {
    throw new Error(`no message in #${HOME_CHANNEL} to introduce ${name} with`)
  }
  await as.label(anchor.id, { unset: ['t-board-actor-seen-never-set'] })
}
