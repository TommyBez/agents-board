import 'server-only'
import { randomUUID } from 'node:crypto'

import { and, eq, gt } from 'drizzle-orm'

import { APP_URL } from '@/lib/app-url'
import { HOUR } from '@/lib/dates'
import { db } from '@/lib/db'
import { inviteRequest } from '@/lib/db/schema'
import { sendEmail } from '@/lib/email'
import type { Outcome } from '@/lib/outcome'

import { isValidEmail, normalizeEmail } from './credentials'
import { inviteRequestNotice } from './emails'
import { INVITE_REQUEST_LIMITS } from './invite-limits'
import { ACCOUNT_PATHS } from './routes'
import { adminEmail } from './status'

const REQUESTS_PER_HOUR = 50

export const requestInvite = async (input: { email: string; name: string; note: string }): Promise<Outcome<'busy' | 'invalid_email'>> => {
  const recent = await db.$count(inviteRequest, gt(inviteRequest.createdAt, new Date(Date.now() - HOUR)))
  if (recent >= REQUESTS_PER_HOUR) {
    return { ok: false, reason: 'busy' }
  }
  const email = normalizeEmail(input.email)
  if (!isValidEmail(email)) {
    return { ok: false, reason: 'invalid_email' }
  }
  const name = input.name.trim().slice(0, INVITE_REQUEST_LIMITS.name) || null
  const note = input.note.trim().slice(0, INVITE_REQUEST_LIMITS.note) || null
  const [created] = await db
    .insert(inviteRequest)
    .values({ id: randomUUID(), email, name, note })
    .onConflictDoNothing()
    .returning({ id: inviteRequest.id })
  if (created !== undefined) {
    await sendEmail(inviteRequestNotice(adminEmail(), { email, name, note }, `${APP_URL}${ACCOUNT_PATHS.admin}`)).catch(
      (error: unknown) => {
        console.error('[t-board] invite request notice failed:', error instanceof Error ? error.message : error)
      }
    )
  }
  return { ok: true }
}

export const rejectRequest = async (requestId: string): Promise<boolean> => {
  const rejected = await db
    .update(inviteRequest)
    .set({ status: 'rejected' })
    .where(and(eq(inviteRequest.id, requestId), eq(inviteRequest.status, 'pending')))
    .returning({ id: inviteRequest.id })
  return rejected.length > 0
}
