import type { ChatMessage } from '@/lib/types'

export const INBOX_VIEWS = ['all', 'unread', 'snoozed'] as const
export type InboxView = (typeof INBOX_VIEWS)[number]

export const INBOX_ACTIONS = ['add', 'read', 'unread', 'remove', 'snooze', 'unsnooze', 'follow', 'unfollow'] as const
type InboxAction = (typeof INBOX_ACTIONS)[number]
/** The changes that name a channel instead of a thread. */
export const CHANNEL_INBOX_ACTIONS = ['follow', 'unfollow'] as const satisfies readonly InboxAction[]
export type InboxChange = { action: InboxAction; id: string; until?: string } | { action: (typeof CHANNEL_INBOX_ACTIONS)[number]; channel: string }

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
