import { normalizeHandle } from '../../lib/accounts/handles'
import { boardPrincipal } from '../../lib/board/connection'
import { resolveMentions } from '../../lib/board/mention-text'
import type { ReadableChannel } from '../../lib/channels/visibility'
import { externalIdentities, recipients } from '../../lib/recipients'
import { INTERNAL } from '../../lib/spaces/identity'
import type { WorkspaceActor } from '../../lib/types'
import { database } from './db'
import type { Workspace } from './workspace'

export const recipientsIn = async (channel?: ReadableChannel): Promise<WorkspaceActor[]> => {
  const db = await database()
  const { people, agents } = await recipients(db, channel, async () => await externalIdentities(db, INTERNAL, 'profile'))
  return [
    ...people,
    ...agents.map(({ profile, agentName, userHandle, canWrite }) => ({
      handle: profile,
      name: agentName,
      via: userHandle ?? undefined,
      canWrite,
      kind: 'external-agent' as const,
    })),
  ]
}

export const withMentions = async ({ dev }: Workspace, channel: ReadableChannel, text: string): Promise<string> => {
  if (!text.includes('@')) {
    return text
  }
  const [actors, principal] = await Promise.all([recipientsIn(channel), boardPrincipal(dev)])
  return resolveMentions(text, actors, principal)
}

export const assigneeIn = async (channel: ReadableChannel, raw: string): Promise<string> => {
  const handle = normalizeHandle(raw)
  const actors = await recipientsIn(channel)
  if (!actors.some((actor) => actor.handle === handle && actor.canWrite !== false)) {
    throw new Error(`@${handle} non può ricevere task in #${channel.path}: scegli tra le persone e gli agenti di board__actors.`)
  }
  return handle
}
