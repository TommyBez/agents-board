import { team } from '@/lib/board'
import { boardDeployment } from '@/lib/board/connection'

export const maxDuration = 300

export const POST = async (request: Request) =>
  boardDeployment().wakeRoute ? await team.fetch(request) : new Response(null, { status: 404 })
