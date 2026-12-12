'use server'

import { and, eq, sql } from 'drizzle-orm'
import { createEmailVerificationToken } from 'better-auth/api'
import { auth, readAuthorization } from '@/lib/auth'
import { ACCOUNT_SUSPENDED, normalizeEmail, WRONG_CREDENTIALS } from '@/lib/accounts/credentials'
import { field, GENERIC_ERROR, type AccountResult } from '@/lib/accounts/forms'
import { ACCOUNT_PATHS, VERIFICATION_LINK_TTL_MS, withQuery } from '@/lib/accounts/routes'
import { suspended } from '@/lib/accounts/membership'
import { clientIp, throttled } from '@/lib/accounts/throttle'
import { db } from '@/lib/db'
import { account, user } from '@/lib/db/schema'
import { sendEmail, verificationEmail } from '@/lib/email'

const TOO_MANY_SENDS = 'Troppi invii in poco tempo. Riprova tra qualche minuto.'

// The dev server logs server function arguments. FormData keeps the password out of its logs.
export async function resendVerificationLink(formData: FormData): Promise<AccountResult> {
  try {
    const email = normalizeEmail(field(formData, 'email'))
    const password = formData.get('password')
    if (!email || typeof password !== 'string' || !password) return { ok: false, error: WRONG_CREDENTIALS }
    if (throttled(`verify-ip:${await clientIp()}`, 10)) return { ok: false, error: TOO_MANY_SENDS }

    const ctx = await auth.$context
    const [row] = await db
      .select({ id: user.id, email: user.email, emailVerified: user.emailVerified, suspended, hash: account.password })
      .from(user)
      .innerJoin(account, and(eq(account.userId, user.id), eq(account.providerId, 'credential')))
      .where(eq(sql`lower(${user.email})`, email))
      .limit(1)
    if (!row?.hash) {
      await ctx.password.hash(password) // same cost as a real check
      return { ok: false, error: WRONG_CREDENTIALS }
    }
    if (!(await ctx.password.verify({ hash: row.hash, password }))) return { ok: false, error: WRONG_CREDENTIALS }
    // Charged only now, so wrong passwords can't use up the address's sends.
    if (throttled(`verify-email:${email}`, 3)) return { ok: false, error: TOO_MANY_SENDS }
    if (row.suspended) return { ok: false, error: ACCOUNT_SUSPENDED }
    if (row.emailVerified) return { ok: false, error: 'Il tuo indirizzo è già confermato: accedi di nuovo.' }

    const { query } = await readAuthorization(field(formData, 'oauthQuery'))
    const callbackURL = withQuery(ACCOUNT_PATHS.onboarding, query)
    const token = await createEmailVerificationToken(ctx.secret, row.email, undefined, VERIFICATION_LINK_TTL_MS / 1000, { userId: row.id })
    const url = `${ctx.baseURL}/verify-email?token=${token}&callbackURL=${encodeURIComponent(callbackURL)}`
    try {
      await sendEmail(verificationEmail(row.email, url))
    } catch (error) {
      console.error('[bacheca] verification email failed:', error instanceof Error ? error.message : error)
      return { ok: false, error: 'Non siamo riusciti a inviare l’email di conferma. Riprova tra poco.' }
    }
    return { ok: true }
  } catch (error) {
    console.error('[bacheca] verification link failed:', error instanceof Error ? error.message : error)
    return { ok: false, error: GENERIC_ERROR }
  }
}
