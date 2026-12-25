import 'server-only'
import { randomBytes } from 'node:crypto'

import { APP_URL } from '../app-url'
import { formatDate } from '../dates'
import { digestOf } from '../digest'
import { invitePath } from './routes'

const SPACE_PREFIX = 'sp_'
const SPACE_TOKEN = new RegExp(`^${SPACE_PREFIX}[A-Za-z0-9_-]{43}$`, 'u')

export const newInvitationToken = (kind: 'workspace' | 'space', ttl: number) => {
  const token = (kind === 'space' ? SPACE_PREFIX : '') + randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + ttl)
  return { digest: digestOf(token), expiresAt, link: { url: APP_URL + invitePath(token), expires: formatDate(expiresAt, 'dayTime') } }
}

export const isSpaceToken = (token: string): boolean => SPACE_TOKEN.test(token)
