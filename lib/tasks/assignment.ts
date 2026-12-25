import type { Board } from '@vercel/board'

import { DEV_PROFILE } from '../agents'
import { boardPrincipal, isLocalPrincipal, profileActor } from '../board/connection'

export interface AssigneeRecord {
  for: string | null
  label: string | null
}

export const assigneeRecord = async (team: Board, writer: Board, assignee: string | null): Promise<AssigneeRecord> => {
  if (assignee === null) {
    return { for: null, label: null }
  }
  const principal = await boardPrincipal(team)
  const local = isLocalPrincipal(principal)
  if (local && assignee !== DEV_PROFILE) {
    return { for: null, label: assignee }
  }
  return { for: profileActor(local ? await boardPrincipal(writer) : principal, assignee), label: null }
}
