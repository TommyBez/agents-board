import type { ChatMessage } from '../types'

export const INBOX_VIEWS = ['all', 'unread', 'snoozed'] as const
export type InboxView = (typeof INBOX_VIEWS)[number]
export const INBOX_LIMIT = 120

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

export interface UnreadSummary {
  count: number
  more: boolean
  channels: string[]
  ids: string[]
}

export const isUnread = (item: Pick<InboxRow, 'unread' | 'unreadTask'>) => item.unread > 0 || item.unreadTask !== null

interface InboxRowState {
  unread: boolean
  snoozed: string | null
  gone: boolean
}

export const changedRow = (row: InboxRowState, change: InboxChange, view: InboxView): InboxRowState => {
  switch (change.action) {
    case 'read':
    case 'unread': {
      return { ...row, unread: change.action === 'unread' }
    }
    case 'remove': {
      return { ...row, gone: true }
    }
    case 'snooze': {
      return { ...row, snoozed: change.until, gone: view !== 'snoozed' }
    }
    case 'unsnooze': {
      return { ...row, snoozed: null, gone: view === 'snoozed' }
    }
    default: {
      return row
    }
  }
}
