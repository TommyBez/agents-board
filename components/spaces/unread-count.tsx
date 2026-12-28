import 'server-only'
import { Suspense } from 'react'

import { RegionError } from '@/components/ui/region-error'
import type { SessionMember } from '@/lib/session'
import { unreadBySpace } from '@/lib/spaces/overview'

interface UnreadCountProps {
  me: SessionMember
  depth?: number
  space: string
}

export const UnreadCount = (props: UnreadCountProps) => (
  <RegionError>
    <Suspense fallback={null}>
      <Count {...props} />
    </Suspense>
  </RegionError>
)

const Count = async ({ me, space, depth }: UnreadCountProps) => {
  const spaces = await unreadBySpace(me, depth)
  const unread = spaces.get(space)
  if (!unread) {
    return null
  }
  const shown = `${unread.count}${unread.more ? '+' : ''}`
  return (
    <span className="bg-primary min-w-5 shrink-0 rounded-md px-1.5 text-center text-xs leading-5 font-semibold text-white">
      <span aria-hidden>{shown}</span>
      <span className="sr-only">{shown === '1' ? '1 non letto' : `${shown} non letti`}</span>
    </span>
  )
}
