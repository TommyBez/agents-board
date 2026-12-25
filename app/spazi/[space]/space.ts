import 'server-only'
import { notFound } from 'next/navigation'
import { cache } from 'react'

import { db } from '@/lib/db'
import { requireOnboardedUser } from '@/lib/session'
import { isOpen, membership } from '@/lib/spaces/access'
import { actorIn } from '@/lib/spaces/actor'
import { returnTo } from '@/lib/spaces/routes'

const CLIENT_VIEW = { side: 'client', manager: false, canConnect: false, welcomed: false, reminders: false } as const

export const spaceOf = cache(async (userId: string, path: string) => await membership(db, userId, path))

export const spaceSession = cache(async (path: string, preview: boolean, thread: string) => {
  const target = returnTo(path, { thread })
  if (!target) {
    notFound()
  }
  const me = await requireOnboardedUser(target)
  const space = await spaceOf(me.userId, path)
  if (!space || !isOpen(space)) {
    notFound()
  }
  const actor = await actorIn(me, space)
  return preview && space.manager ? { space: { ...space, ...CLIENT_VIEW }, actor, me: null } : { space, actor, me }
})
