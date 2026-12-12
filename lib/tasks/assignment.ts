import 'server-only'
import type { Board } from '@vercel/board'
import { DEV_PROFILE } from '@/lib/agents'
import { team } from '@/lib/board'
import { boardPrincipal, isLocalPrincipal, profileActor } from '@/lib/board/connection'
import { readableChannel } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listMentionable } from '@/lib/people'
import { ASSIGNEE_LABEL } from './labels'
import { actsInPerson, type TaskViewer } from './policy'

/** Who can receive work in this channel from this viewer, or null when the channel is not readable. */
export async function assignmentDirectory(channel: string, viewer: TaskViewer): Promise<Set<string> | null> {
  const scope = await readableChannel(pool, channel, viewer.person.userId)
  if (!scope) return null
  const { people, agents } = await listMentionable(viewer.person, scope)
  // Dev takes work only from the administrator in person, never through an agent.
  const assignable = agents.filter((agent) => agent.canWrite !== false && (agent.handle !== DEV_PROFILE || actsInPerson(viewer)))
  return new Set([...people, ...assignable].map(({ handle }) => handle))
}

// Shared boards run all Bacheca identities as profiles of one deployment. Native "for"
// fences the claim and delivers assignment/ready events to the right inbox. In-process
// local() gives each profile a different principal, so only the existing label can route
// between them. Dev always needs a native reservation before any dispatch.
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
