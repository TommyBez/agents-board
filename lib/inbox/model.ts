import type { ChatMessage } from '@/lib/types'

export const INBOX_VIEWS = ['all', 'unread', 'snoozed'] as const
export type InboxView = (typeof INBOX_VIEWS)[number]

export const INBOX_ACTIONS = ['add', 'read', 'unread', 'remove', 'snooze', 'unsnooze', 'follow', 'unfollow'] as const
type InboxAction = (typeof INBOX_ACTIONS)[number]
export const FOLLOW_ACTIONS = ['follow', 'unfollow'] as const satisfies readonly InboxAction[]

export type InboxChange =
  | { action: 'snooze'; id: string; until: string }
  | { action: Exclude<InboxAction, 'snooze'>; id: string }
  | { action: (typeof FOLLOW_ACTIONS)[number]; channel: string }

export interface InboxRow {
  id: string
  thread: string
  first: ChatMessage
  last: ChatMessage
  reasons: string[]
  unread: number
  unreadFrom: string | null
  unreadTask: 'assigned' | 'ready' | null
  snoozed: string | null
  at: string
}

export function isUnread(item: Pick<InboxRow, 'unread' | 'unreadTask'>) {
  return item.unread > 0 || item.unreadTask !== null
}
