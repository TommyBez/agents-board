import type { Board } from '@vercel/board'

import { DEV_PROFILE } from '../agents'
import { boardPrincipal, isLocalPrincipal, profileActor } from '../board/connection'

export interface AssigneeRecord {
  for: string | null
  label: string | null
}

export const assigneeRecord = async (team: Board, writer: Board, assignee: string | null): Promise<AssigneeRecord> => {
  const local = assignee !== null && isLocalPrincipal(await boardPrincipal(team))
  if (assignee === null || (local && assignee !== DEV_PROFILE)) {
    return { for: null, label: assignee }
  }
  return { for: profileActor(await boardPrincipal(local ? writer : team), assignee), label: null }
}
