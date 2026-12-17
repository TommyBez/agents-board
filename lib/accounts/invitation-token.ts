import { createHash, randomBytes } from 'node:crypto'
import { APP_URL } from '../app-url'
import { invitePath } from './routes'

type InvitationKind = 'workspace' | 'space'

const MAX_TOKEN = 128
const SPACE_PREFIX = 'sp_'
const SPACE_TOKEN = new RegExp(`^${SPACE_PREFIX}[A-Za-z0-9_-]{43}$`)

export function tokenDigest(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function newInvitationToken(kind: InvitationKind): { url: string; digest: string } {
  const token = (kind === 'space' ? SPACE_PREFIX : '') + randomBytes(32).toString('base64url')
  return { url: APP_URL + invitePath(token), digest: tokenDigest(token) }
}

export function isInvitationToken(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_TOKEN
}

export function invitationKind(token: string): InvitationKind {
  return SPACE_TOKEN.test(token) ? 'space' : 'workspace'
}
