import 'server-only'
import { findSpaceInvitation } from '@/lib/spaces/invitations'

import { normalizeEmail } from './credentials'
import { invitationKind } from './invitation-token'
import { findWorkspaceInvitation } from './workspace-invitations'

const LOOKUPS = { workspace: findWorkspaceInvitation, space: findSpaceInvitation }

export const findInvitation = async (token: string) => await LOOKUPS[invitationKind(token)](token)

export const isInvited = async (token: string, email: string): Promise<boolean> => {
  const invitation = await findInvitation(token)
  return invitation?.email === normalizeEmail(email)
}
