import 'server-only'
import type { MessageView } from '@vercel/board'
import { readableRoot } from '@/lib/board/threads'

// Legacy tasks can reference other channels. Reuse the roots already visible on this page,
// and disclose an off-page dependency only after checking its channel.
export async function dependencyRoots(messages: (MessageView | null | undefined)[], userId: string) {
  const visible = new Map<string, MessageView>()
  const needs = new Set<string>()
  for (const message of messages) {
    if (!message?.task) continue
    if (!message.deleted) visible.set(message.id, message)
    for (const id of message.task.needs) needs.add(id)
  }
  await Promise.all([...needs].map(async (id) => {
    if (visible.has(id)) return
    try {
      const dependency = await readableRoot(id, userId)
      if (dependency?.task && !dependency.deleted && dependency.id === id) visible.set(id, dependency)
    } catch (error) {
      console.error('[bacheca] cannot check task dependency:', error)
    }
  }))
  return visible
}

export async function visibleDependencies(messages: (MessageView | null | undefined)[], userId: string) {
  return new Set((await dependencyRoots(messages, userId)).keys())
}
