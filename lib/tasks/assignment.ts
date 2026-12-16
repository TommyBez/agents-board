import 'server-only'
import type { Board } from '@vercel/board'
import { DEV_PROFILE } from '@/lib/agents'
import { team } from '@/lib/board'
import { boardPrincipal, isLocalPrincipal, profileActor } from '@/lib/board/connection'
import { readableChannel } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listMentionable } from '@/lib/people'
import { participants } from '@/lib/spaces/directory'
import { acceptsAssignment } from '@/lib/spaces/model'
import { ASSIGNEE_LABEL } from './labels'
import { actsInPerson, type TaskViewer } from './policy'

export async function assignmentDirectory(channel: string, viewer: TaskViewer): Promise<Set<string> | null> {
  const scope = await readableChannel(pool, channel, viewer.person.userId, { organizationId: viewer.space?.id })
  if (!scope) return null
  const space = viewer.space
  if (space) return new Set((await participants(space)).filter((p) => acceptsAssignment(space, p, !actsInPerson(viewer))).map((p) => p.handle))
  const { people, agents } = await listMentionable(viewer.person, scope)
  const assignable = agents.filter((agent) => agent.canWrite !== false && (agent.handle !== DEV_PROFILE || actsInPerson(viewer)))
  return new Set([...people, ...assignable].map(({ handle }) => handle))
}

export async function reservation(writer: Board, assignee: string | null) {
  if (!assignee) return null
  const principal = await boardPrincipal(team)
  if (isLocalPrincipal(principal)) {
    return assignee === DEV_PROFILE ? profileActor(await boardPrincipal(writer), DEV_PROFILE) : null
  }
  return profileActor(principal, assignee)
}

export async function assignment(writer: Board, assignee: string | null, labels?: Record<string, string>) {
  const actor = await reservation(writer, assignee)
  return {
    ...(actor ? { for: actor } : {}),
    labels: assignee ? { ...labels, [ASSIGNEE_LABEL]: assignee } : labels,
  }
}
