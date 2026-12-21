import { team } from '@/lib/board'
import { boardDeployment } from '@/lib/board/connection'

export const maxDuration = 300

export const POST = async (request: Request) => {
  if (!boardDeployment().wakeRoute) {
    return new Response(null, { status: 404 })
  }
  return await team.fetch(request)
}
