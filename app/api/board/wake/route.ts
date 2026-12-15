import { team } from '@/lib/board'
import { boardDeployment } from '@/lib/board/connection'

export const runtime = 'nodejs'
export const maxDuration = 300

export async function POST(request: Request) {
  if (!boardDeployment().wakeRoute) return new Response(null, { status: 404 })
  return team.fetch(request)
}
