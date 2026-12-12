import 'server-only'
import type { Board } from '@vercel/board'
import { DEV_PROFILE } from '@/lib/agents'
import { team } from '@/lib/board'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { readableChannel } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listMentionable } from '@/lib/people'
import { ASSIGNEE_LABEL } from './policy'

export async function assignmentDirectory(channel: string, member: { userId: string; isAdmin: boolean }) {
  const scope = await readableChannel(pool, channel, member.userId)
  if (!scope) return null
  const { people, agents } = await listMentionable(member, scope)
  return new Set([...people, ...agents.filter((agent) => agent.canWrite !== false)].map(({ handle }) => handle))
}

// Shared boards run all Bacheca identities as profiles of one deployment. Native "for"
// fences the claim and delivers assignment/ready events to the right inbox. In-process
// local() gives each profile a different principal, so only the existing label can route
// between them. Dev always needs a native reservation before any dispatch.
export async function reservation(writer: Board, assignee: string | null) {
  if (!assignee) return null
  const principal = await boardPrincipal(team)
  if (principal === 'board:client') {
    return assignee === DEV_PROFILE ? `${await boardPrincipal(writer)}+${DEV_PROFILE}` : null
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
