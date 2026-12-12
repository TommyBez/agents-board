import 'server-only'
import type { MessageView } from '@vercel/board'
import { readableRoot } from '@/lib/board/threads'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { taskSnapshot } from './snapshot'

export const DEPENDENCY_PREVIEW = 240

// Legacy tasks can reference other channels. Reuse the roots already visible on this page,
// and disclose an off-page dependency only after checking its channel.
export async function dependencyRoots(messages: (MessageView | null | undefined)[], access: ChannelAccess) {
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
      const dependency = await readableRoot(id, access)
      if (dependency?.task) visible.set(id, dependency)
    } catch (error) {
      console.error('[bacheca] cannot check task dependency:', error)
    }
  }))
  return visible
}

/** The dependencies of a task root that its reader may see, as found in dependencyRoots' map. */
export function dependencyOutcomes(root: MessageView, visible: ReadonlyMap<string, MessageView>) {
  return (root.task?.needs ?? []).flatMap((id) => {
    const dependency = visible.get(id)
    const snapshot = dependency && taskSnapshot(dependency)
    return snapshot ? [snapshot] : []
  })
}
