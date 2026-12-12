import { team } from '@/lib/board'
import { deployed } from '@/lib/board/watch'

export const runtime = 'nodejs'
export const maxDuration = 300

// This path accepts wake-ups only. Board pulls the actual matches with the
// deployment's OIDC identity and acknowledges them after the watcher finishes.
export async function POST(request: Request) {
  if (!deployed() || process.env.BOARD_URL) return new Response(null, { status: 404 })
  return team.fetch(request)
}
