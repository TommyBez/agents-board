import 'server-only'
import type { MessageView } from '@vercel/board'

import { mentionsAsHandles } from '@/lib/board/mention-text'
import { readableRoot } from '@/lib/board/threads'
import type { ChannelAccess } from '@/lib/channels/visibility'

import { isTaskRoot } from './policy'
import { taskSnapshot } from './snapshot'

const DEPENDENCY_PREVIEW = 240

export const dependencyRoots = async (messages: (MessageView | null | undefined)[], access: ChannelAccess) => {
  const roots = messages.filter(isTaskRoot)
  const visible = new Map<string, MessageView>(roots.filter(({ deleted }) => !deleted).map((root) => [root.id, root]))
  const missing = new Set(roots.flatMap(({ task }) => task.needs).filter((id) => !visible.has(id)))
  await Promise.all(
    Array.from(missing, async (id) => {
      try {
        const dependency = await readableRoot(id, access)
        if (isTaskRoot(dependency)) {
          visible.set(id, dependency)
        }
      } catch (error) {
        console.error('[t-board] cannot check task dependency:', error)
      }
    })
  )
  return visible
}

export const dependencyOutcomes = (root: MessageView, visible: ReadonlyMap<string, MessageView>, names: Map<string, string>) =>
  (root.task?.needs ?? [])
    .flatMap((id) => visible.get(id) ?? [])
    .flatMap((dependency) => taskSnapshot(dependency) ?? [])
    .map(({ id, root: { text }, state, assignee, result, reason, blocked }) => ({
      id,
      text: mentionsAsHandles(text, names).slice(0, DEPENDENCY_PREVIEW),
      state,
      assignee,
      result,
      reason: reason ?? blocked?.reason ?? null,
    }))
