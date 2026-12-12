import { experimental_verifyMcpEvent, Experimental_McpEventVerificationError } from '@vercel/connect/mcp'
import { receiveEvent } from '@/lib/mcp/events/receive'
import { eventConfig, EVENTS_PATH } from '@/lib/mcp/events/source'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(request: Request) {
  if (!eventConfig()) return new Response(null, { status: 404 })
  try {
    const delivery = await experimental_verifyMcpEvent(request, { path: EVENTS_PATH })
    return new Response(null, { status: await receiveEvent(delivery) })
  } catch (error) {
    const invalid = error instanceof Experimental_McpEventVerificationError && error.code === 'invalid_delivery'
    // Keep temporary verification, storage or Queue failures visible to the upstream sender.
    return new Response(null, { status: invalid ? 401 : 503 })
  }
}
