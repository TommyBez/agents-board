import { createHash } from 'node:crypto'
import { z } from 'zod'
import { MESSAGE_ID_PATTERN } from './board/limits'
import { CHANNEL_PATTERN } from './channels/policy'

export const CLIENT_ID_PATTERN = /^[\w-]{8,64}$/
export const MAX_CURSOR = 2048

export const messageIdSchema = z.string().regex(MESSAGE_ID_PATTERN)
export const clientIdSchema = z.string().regex(CLIENT_ID_PATTERN)
export const channelSchema = z.string().regex(CHANNEL_PATTERN)
export const cursorSchema = z.string().min(1).max(MAX_CURSOR)

export function idempotentMessageId(writer: string, key: string): string {
  return createHash('sha256').update(`${writer}\n${key}`).digest('hex').slice(0, 32)
}
