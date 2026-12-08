import { listActors, listChannels } from '@/lib/chat'

export async function GET() {
  const [channels, actors] = await Promise.all([listChannels(), listActors()])
  return Response.json({ channels, actors })
}
