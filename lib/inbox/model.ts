import type { InboxItemView } from '@vercel/board'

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

export const isUnread = (item: Pick<InboxItemView, 'unread' | 'unreadTask'>) => item.unread > 0 || item.unreadTask !== null

interface InboxRowState {
  unread: boolean
  snoozed: string | null
  gone: boolean
}

export const changedRow = (row: InboxRowState, change: InboxChange, view: InboxView): InboxRowState => {
  if (change.action === 'read' || change.action === 'unread') {
    return { ...row, unread: change.action === 'unread' }
  }
  if (change.action === 'remove') {
    return { ...row, gone: true }
  }
  if (change.action === 'snooze') {
    return { ...row, snoozed: change.until, gone: view !== 'snoozed' }
  }
  return change.action === 'unsnooze' ? { ...row, snoozed: null, gone: view === 'snoozed' } : row
}
