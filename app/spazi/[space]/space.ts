import 'server-only'
import { notFound } from 'next/navigation'
import { cache } from 'react'

import { db } from '@/lib/db'
import { requireOnboardedUser } from '@/lib/session'
import { isOpen, membership } from '@/lib/spaces/access'
import { actorIn } from '@/lib/spaces/actor'
import { isShared } from '@/lib/spaces/identity'
import { returnTo } from '@/lib/spaces/return'
import { spaceViewer } from '@/lib/spaces/viewer'

export const spaceOf = cache(async (userId: string, path: string) => await membership(db, userId, path))

export const spaceSession = cache(async (path: string, preview: boolean, thread: string) => {
  const target = returnTo(path, { thread })
  if (!target || !isShared(path)) {
    notFound()
  }
  const me = await requireOnboardedUser(target)
  const space = await spaceOf(me.userId, path)
  if (!space || !isOpen(space)) {
    notFound()
  }
  const actor = await actorIn(me, space)
  return { space, actor, viewer: spaceViewer(space, me, preview) }
})
