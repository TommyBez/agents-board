import 'server-only'
import type { MessageView } from '@vercel/board'
import { readableRoot } from '@/lib/board/threads'

// Legacy tasks can reference other channels. Reuse the roots already visible on this page,
// and disclose an off-page dependency only after checking its channel.
export async function visibleDependencies(messages: (MessageView | null | undefined)[], userId: string): Promise<Set<string>> {
  const visible = new Set<string>()
  const needs = new Set<string>()
  for (const message of messages) {
    if (!message?.task) continue
    visible.add(message.id)
    for (const id of message.task.needs) needs.add(id)
  }
  await Promise.all([...needs].map(async (id) => {
    if (visible.has(id)) return
    try {
      if (await readableRoot(id, userId)) visible.add(id)
    } catch (error) {
      console.error('[bacheca] cannot check task dependency:', error)
    }
  }))
  return visible
}
