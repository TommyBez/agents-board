import 'server-only'
import { randomBytes } from 'node:crypto'

import { APP_URL } from '../app-url'
import { digestOf } from '../digest'
import { invitePath } from './routes'

const SPACE_PREFIX = 'sp_'
const SPACE_TOKEN = new RegExp(`^${SPACE_PREFIX}[A-Za-z0-9_-]{43}$`, 'u')

export const newInvitationToken = (kind: 'workspace' | 'space'): { url: string; digest: string } => {
  const token = (kind === 'space' ? SPACE_PREFIX : '') + randomBytes(32).toString('base64url')
  return { url: APP_URL + invitePath(token), digest: digestOf(token) }
}

export const isSpaceToken = (token: string): boolean => SPACE_TOKEN.test(token)
