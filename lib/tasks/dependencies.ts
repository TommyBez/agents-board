import 'server-only'
import type { MessageView } from '@vercel/board'

import { mentionsAsHandles } from '@/lib/board/mention-text'
import { readableRoot } from '@/lib/board/threads'
import type { ChannelAccess } from '@/lib/channels/visibility'

import { taskSnapshot } from './snapshot'

const DEPENDENCY_PREVIEW = 240

export const dependencyRoots = async (messages: (MessageView | null | undefined)[], access: ChannelAccess) => {
  const visible = new Map<string, MessageView>()
  const needs = new Set<string>()
  for (const message of messages) {
    if (!message?.task) {
      continue
    }
    if (!message.deleted) {
      visible.set(message.id, message)
    }
    for (const id of message.task.needs) {
      needs.add(id)
    }
  }
  await Promise.all(
    [...needs].map(async (id) => {
      if (visible.has(id)) {
        return
      }
      try {
        const dependency = await readableRoot(id, access)
        if (dependency?.task) {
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
  (root.task?.needs ?? []).flatMap((id) => {
    const dependency = visible.get(id)
    const task = dependency && taskSnapshot(dependency)
    if (!task) {
      return []
    }
    return [
      {
        id: task.id,
        text: mentionsAsHandles(task.root.text, names).slice(0, DEPENDENCY_PREVIEW),
        state: task.state,
        assignee: task.assignee,
        result: task.result,
        reason: task.reason ?? task.blocked?.reason ?? null,
      },
    ]
  })
