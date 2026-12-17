import 'server-only'
import { findSpaceInvitation } from '@/lib/spaces/invitations'
import { normalizeEmail } from './credentials'
import { invitationKind } from './invitation-token'
import { findWorkspaceInvitation } from './workspace-invitations'

const LOOKUPS = { workspace: findWorkspaceInvitation, space: findSpaceInvitation }

export async function findInvitation(token: string) {
  return LOOKUPS[invitationKind(token)](token)
}

export async function isInvited(token: string, email: string): Promise<boolean> {
  return (await findInvitation(token))?.email === normalizeEmail(email)
}
