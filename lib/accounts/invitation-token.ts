import 'server-only'
import { createHash, randomBytes } from 'node:crypto'

import { APP_URL } from '../app-url'
import { invitePath } from './routes'

const MAX_TOKEN = 128

export const tokenDigest = (token: string): string => createHash('sha256').update(token).digest('hex')

export const newInvitationToken = (): { url: string; digest: string } => {
  const token = randomBytes(32).toString('base64url')
  return { url: APP_URL + invitePath(token), digest: tokenDigest(token) }
}

export const isInvitationToken = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_TOKEN
