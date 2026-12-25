import 'server-only'
import { randomUUID } from 'node:crypto'

import { and, eq, gt } from 'drizzle-orm'

import { APP_URL } from '@/lib/app-url'
import { HOUR } from '@/lib/dates'
import { db } from '@/lib/db'
import { inviteRequest } from '@/lib/db/schema'
import { sendEmail } from '@/lib/email'
import type { SessionMember } from '@/lib/session'
import { demand } from '@/lib/user-error'

import { isValidEmail, normalizeEmail } from './credentials'
import { inviteRequestNotice } from './emails'
import { INVITE_REQUEST_LIMITS } from './invite-limits'
import { accountByEmail } from './membership'
import { ACCOUNT_PATHS } from './routes'
import { adminEmail } from './status'
import { inviteRecipient } from './workspace-invitations'

const REQUESTS_PER_HOUR = 50

export const requestInvite = async (input: { email: string; name: string; note: string }): Promise<void> => {
  const recent = await db.$count(inviteRequest, gt(inviteRequest.createdAt, new Date(Date.now() - HOUR)))
  demand(recent < REQUESTS_PER_HOUR, 'Stiamo ricevendo molte richieste. Riprova più tardi.')
  const email = normalizeEmail(input.email)
  demand(isValidEmail(email), 'Inserisci un indirizzo email valido.')
  if ((await accountByEmail(db, email)) !== null) {
    return
  }
  const name = input.name.trim().slice(0, INVITE_REQUEST_LIMITS.name) || null
  const note = input.note.trim().slice(0, INVITE_REQUEST_LIMITS.note) || null
  const { rowCount } = await db.insert(inviteRequest).values({ id: randomUUID(), email, name, note }).onConflictDoNothing()
  if (rowCount === 1) {
    await sendEmail(inviteRequestNotice(adminEmail(), { email, name, note }, `${APP_URL}${ACCOUNT_PATHS.admin}`)).catch(
      (error: unknown) => {
        console.error('[t-board] invite request notice failed:', error instanceof Error ? error.message : error)
      }
    )
  }
}

const decide = async (tx: Pick<typeof db, 'update'>, requestId: string, status: 'approved' | 'rejected') => {
  const [request] = await tx
    .update(inviteRequest)
    .set({ status })
    .where(and(eq(inviteRequest.id, requestId), eq(inviteRequest.status, 'pending')))
    .returning({ email: inviteRequest.email, requestId: inviteRequest.id })
  demand(request !== undefined, 'Richiesta non trovata o già gestita.')
  return request
}

export const approveRequest = async (requestId: string, admin: SessionMember): Promise<void> => {
  await inviteRecipient(async (tx) => await decide(tx, requestId, 'approved'), admin)
}

export const rejectRequest = async (requestId: string): Promise<void> => {
  await decide(db, requestId, 'rejected')
}
