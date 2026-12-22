import type { NamedActor } from '../types'

export const MAX_STATUS = 50
export const TYPING_LEASE_SECONDS = 7
export const TYPING_REPEAT_MS = 3500
export const TYPING_TIMEOUT_MS = 3000

export interface LiveStatus {
  thread: string
  handle: string
  status: string | null
}

export type TypingActor = NamedActor & Omit<LiveStatus, 'handle'>

export const TYPING_THREAD_HEADER = 'x-t-board-thread'
