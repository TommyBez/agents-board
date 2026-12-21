import 'server-only'
import type { Board } from '@vercel/board'

import { DEV_PROFILE } from '@/lib/agents'
import { team } from '@/lib/board'
import { boardPrincipal, isLocalPrincipal, profileActor } from '@/lib/board/connection'

export interface AssigneeRecord {
  for: string | null
  label: string | null
}

export const assigneeRecord = async (writer: Board, assignee: string | null): Promise<AssigneeRecord> => {
  if (assignee === null) {
    return { for: null, label: null }
  }
  const principal = await boardPrincipal(team)
  if (!isLocalPrincipal(principal)) {
    return { for: profileActor(principal, assignee), label: null }
  }
  if (assignee === DEV_PROFILE) {
    return { for: profileActor(await boardPrincipal(writer), DEV_PROFILE), label: null }
  }
  return { for: null, label: assignee }
}
