import { getViewer, listThreads } from '@/lib/chat'

export async function GET(_: Request, { params }: { params: Promise<{ channel: string }> }) {
  const { channel } = await params
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(channel)) return Response.json({ error: 'invalid channel' }, { status: 400 })
  return Response.json(await listThreads(channel, await getViewer()))
}
