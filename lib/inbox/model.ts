import { snippet } from '../messages/snippet'
import { withoutExpectedResult } from '../tasks/expected-result'
import type { ChatMessage, Page } from '../types'

export const INBOX_VIEWS = ['all', 'unread', 'snoozed'] as const
export type InboxView = (typeof INBOX_VIEWS)[number]
export const INBOX_PAGE = 40

export const INBOX_ACTIONS = ['add', 'read', 'unread', 'remove', 'snooze', 'unsnooze', 'follow', 'unfollow'] as const
type InboxAction = (typeof INBOX_ACTIONS)[number]
export const FOLLOW_ACTIONS = ['follow', 'unfollow'] as const satisfies readonly InboxAction[]

export type InboxChange =
  | { action: 'snooze'; id: string; until: string }
  | { action: Exclude<InboxAction, 'snooze'>; id: string }
  | { action: (typeof FOLLOW_ACTIONS)[number]; channel: string }

export interface InboxRow {
  version: number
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

export type InboxPage = Page<InboxRow> & { feed: string | null }

export interface InboxPreview {
  author: ChatMessage['author']
  text: string
  context: string | null
}

export interface UnreadSummary {
  count: number
  more: boolean
  channels: string[]
  ids: string[]
}

export const isUnread = (item: Pick<InboxRow, 'unread' | 'unreadTask'>) => item.unread > 0 || item.unreadTask !== null

export const inboxPreview = ({ first, last }: Pick<InboxRow, 'first' | 'last'>): InboxPreview => {
  const firstText = first.deleted ? '' : snippet(withoutExpectedResult(first.text))
  const lastText = last.deleted ? '' : snippet(withoutExpectedResult(last.text))
  if (last.id !== first.id && lastText !== '') {
    return { author: last.author, text: lastText, context: firstText || null }
  }
  return { author: first.author, text: firstText, context: null }
}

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
