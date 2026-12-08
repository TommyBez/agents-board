import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { eq } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { profile } from '@/lib/db/schema'

export interface SessionUser {
  userId: string
  email: string
  handle: string | null
}

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return null
  const [row] = await db.select({ handle: profile.handle }).from(profile).where(eq(profile.userId, session.user.id)).limit(1)
  return { userId: session.user.id, email: session.user.email, handle: row?.handle ?? null }
})
