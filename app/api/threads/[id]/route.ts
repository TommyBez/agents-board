import { BoardError } from '@vercel/board'
import { getViewer, readThread } from '@/lib/chat'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    return Response.json(await readThread(id, await getViewer()))
  } catch (error) {
    if (error instanceof BoardError && error.status === 404) return Response.json({ error: 'not found' }, { status: 404 })
    throw error
  }
}
