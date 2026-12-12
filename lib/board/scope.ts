import 'server-only'
import type { ProfileOption } from '@vercel/board'
import { team } from '@/lib/board'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'

// Scope at Board as well as in Bacheca. In particular a workspace-wide search, feed or
// inbox must never start with the deployment's unrestricted view of the board.
export async function scopedBoard(userId: string, profile: ProfileOption, canWrite = false) {
  const access = await channelAccess(pool, userId)
  const can: Record<string, readonly ('read' | 'post' | 'react' | 'label')[]> = {
    '*': canWrite ? ['read', 'post', 'react', 'label'] : ['read'],
  }
  for (const path of access.denied) can[path] = []
  return { board: team.as(profile, { can }), canRead: access.canRead }
}
