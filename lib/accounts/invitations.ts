import 'server-only'
import { findSpaceInvitation } from '@/lib/spaces/invitations'

import { normalizeEmail } from './credentials'
import { isSpaceToken } from './invitation-token'
import { findWorkspaceInvitation } from './workspace-invitations'

export const findInvitation = async (token: string) =>
  await (isSpaceToken(token) ? findSpaceInvitation(token) : findWorkspaceInvitation(token))

export const isInvited = async (token: string, email: string): Promise<boolean> => {
  const invitation = await findInvitation(token)
  return invitation?.email === normalizeEmail(email)
}
