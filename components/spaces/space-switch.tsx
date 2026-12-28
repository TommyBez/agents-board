import 'server-only'
import { Suspense } from 'react'

import { RegionError } from '@/components/ui/region-error'
import { db } from '@/lib/db'
import type { SessionMember } from '@/lib/session'
import { reachableSpaces } from '@/lib/spaces/access'
import { pendingInvitations } from '@/lib/spaces/invitations'
import type { Space } from '@/lib/spaces/model'
import { unreadBySpace } from '@/lib/spaces/overview'

import { SpaceMenu } from './menus'
import { UnreadCount } from './unread-count'

interface SpaceSwitchProps {
  me: SessionMember
  current?: Pick<Space, 'id' | 'name' | 'path'>
  className: string
}

export const SpaceSwitch = async ({ me, current, className }: SpaceSwitchProps) => {
  const [spaces, { length: invitations }] = await Promise.all([reachableSpaces(db, me.userId), pendingInvitations(me.userId)])
  return (
    <SpaceMenu
      key={current?.id ?? 'all'}
      items={spaces.map(({ id, name, path, status }) => ({ id, name, path, status, unread: <UnreadCount me={me} space={path} /> }))}
      current={current && { id: current.id, name: current.name }}
      news={
        invitations > 0 ? (
          <NewsDot />
        ) : (
          <RegionError>
            <Suspense fallback={null}>
              <UnreadElsewhere me={me} current={current?.path} />
            </Suspense>
          </RegionError>
        )
      }
      invitations={invitations}
      className={className}
    />
  )
}

const UnreadElsewhere = async ({ me, current }: { me: SessionMember; current?: string }) => {
  const unread = await unreadBySpace(me)
  return [...unread.keys()].some((space) => space !== current) && <NewsDot />
}

const NewsDot = () => (
  <span className="bg-primary size-2 shrink-0 rounded-full">
    <span className="sr-only">Novità in altri spazi</span>
  </span>
)
