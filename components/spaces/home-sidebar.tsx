import 'server-only'
import { PopoverTrigger } from '@ui-sdk/react/popover'
import { ChevronsUpDown, LayoutGrid, X } from 'lucide-react'
import { Suspense } from 'react'

import { AccountPopover } from '@/components/account/account-popover'
import { Brand } from '@/components/brand'
import { IntentLink, SidebarLink } from '@/components/t-board/sidebar-nav'
import { CollapseSidebarButton } from '@/components/t-board/sidebar-toggle'
import { NAVIGATION, SidebarHeader } from '@/components/t-board/workspace-frame'
import { Avatar } from '@/components/ui/avatar'
import { RegionError } from '@/components/ui/region-error'
import { fullName } from '@/lib/accounts/profile'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import type { SessionMember } from '@/lib/session'
import { spaceState, spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { waitingBySpace } from '@/lib/spaces/overview'
import { SPACES, spaceEntry } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

import { NewSpaceButton } from './new-space-button'
import { SpaceAvatar } from './space-avatar'
import { UnreadCount } from './unread-count'

const HideSidebar = () => (
  <>
    <button
      className="icon-btn md:hidden"
      type="button"
      aria-label="Chiudi navigazione"
      popoverTarget={NAVIGATION}
      popoverTargetAction="hide"
    >
      <X />
    </button>
    <CollapseSidebarButton />
  </>
)

const SpaceAttentionDot = async ({ me, space, depth }: { me: SessionMember; space: string; depth: number }) => {
  const waiting = await waitingBySpace(me, depth)
  const attention = waiting.get(space)
  if (!attention) {
    return null
  }
  const label = attention.count === 1 ? '1 richiede attenzione' : `${attention.count} richiedono attenzione`
  return (
    <span title={label} className={cn('size-2 shrink-0 rounded-full', attention.failed ? 'bg-destructive' : 'bg-amber-500')}>
      <span className="sr-only">{label}</span>
    </span>
  )
}

interface HomeSidebarProps {
  me: SessionMember
  spaces: Space[]
  invitations: number
  depth: number
}

export const HomeSidebar = ({ me, spaces, invitations, depth }: HomeSidebarProps) => {
  const active = spaces.filter((space) => space.status === 'active')
  const inactive = spaces.filter((space) => space.status !== 'active')
  const displayName = fullName(me.firstName, me.lastName)

  return (
    <>
      <SidebarHeader>
        <SidebarLink href={SPACES} aria-label="T-Board, Home">
          <Brand />
        </SidebarLink>
        <HideSidebar />
      </SidebarHeader>

      <div className="shrink-0 px-3 pb-2">
        <SidebarLink href={SPACES} aria-current="page" className="nav-item font-medium">
          <LayoutGrid />
          <span className="truncate">Home</span>
          {invitations > 0 && (
            <span className="bg-primary/15 text-primary ml-auto rounded-full px-2 py-0.5 text-xs font-semibold">
              {invitations} {invitations === 1 ? 'invito' : 'inviti'}
            </span>
          )}
        </SidebarLink>
      </div>

      <div className="scroll-pane space-y-5 px-3 pt-2 pb-5">
        <section aria-label="I tuoi spazi" className="border-sidebar-border border-t pt-3">
          <div className="mb-1 flex h-7 items-center justify-between pl-2.5">
            <h2 className="eyebrow">I tuoi spazi</h2>
            {me.isAdmin && <NewSpaceButton iconOnly />}
          </div>
          {active.length > 0 ? (
            <ul className="space-y-0.5">
              {active.map((space) => (
                <li key={space.id}>
                  <IntentLink href={spaceEntry(space)} className="nav-item font-medium">
                    <SpaceAvatar space={space} size="sm" />
                    <span className="min-w-0 flex-1 truncate">{spaceTitle(space)}</span>
                    <span className="ml-auto flex shrink-0 items-center gap-1.5">
                      <RegionError>
                        <Suspense fallback={null}>
                          <SpaceAttentionDot me={me} space={space.path} depth={depth} />
                        </Suspense>
                      </RegionError>
                      <UnreadCount depth={depth} me={me} space={space.path} />
                    </span>
                  </IntentLink>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sidebar-muted px-2.5 py-2 text-[13px]">Nessuno spazio attivo</p>
          )}
        </section>

        {inactive.length > 0 && (
          <section aria-label="Bozze e archiviati" className="border-sidebar-border border-t pt-3">
            <div className="mb-1 flex h-7 items-center justify-between px-2.5">
              <h2 className="eyebrow">Bozze e archiviati</h2>
              <span className="text-sidebar-muted text-xs font-medium tabular-nums">{inactive.length}</span>
            </div>
            <ul className="space-y-0.5">
              {inactive.map((space) => (
                <li key={space.id}>
                  <IntentLink href={spaceEntry(space)} className="nav-item text-sidebar-muted">
                    <SpaceAvatar space={space} size="sm" className="opacity-75" />
                    <span className="min-w-0 flex-1 truncate">{spaceTitle(space)}</span>
                    <span className="ml-auto shrink-0 text-xs">{spaceState[space.status]}</span>
                  </IntentLink>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <div className="safe-bottom border-sidebar-border mt-auto shrink-0 border-t px-3 pt-2.5">
        <AccountPopover
          handle={me.handle}
          isAdmin={me.isAdmin}
          agentsHref={ACCOUNT_PATHS.agents}
          side="top"
          align="start"
          trigger={
            <PopoverTrigger title="Menu account" className="nav-item gap-2.5 py-1.5 pr-3 pl-2">
              <span className="sr-only">Menu account</span>
              <Avatar handle={me.handle} kind="human" name={displayName} />
              <span className="text-foreground min-w-0 flex-1 truncate text-[14px] font-semibold">{displayName}</span>
              <ChevronsUpDown />
            </PopoverTrigger>
          }
        />
      </div>
    </>
  )
}
