import type { ChatMessage } from '@/lib/types'

export const INBOX_VIEWS = ['all', 'unread', 'snoozed'] as const
export type InboxView = (typeof INBOX_VIEWS)[number]

export const INBOX_ACTIONS = ['add', 'read', 'unread', 'remove', 'snooze', 'unsnooze', 'follow', 'unfollow'] as const
export type InboxAction = (typeof INBOX_ACTIONS)[number]
export type InboxChange = { action: InboxAction; id: string; until?: string } | { action: 'follow' | 'unfollow'; channel: string }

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

export interface InboxData {
  items: InboxRow[]
  older: string | null
}

export function isUnread(item: Pick<InboxRow, 'unread' | 'unreadTask'>) {
  return item.unread > 0 || item.unreadTask !== null
}
