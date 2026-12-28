import 'server-only'
import { PopoverTrigger } from '@ui-sdk/react/popover'
import { ChevronRight, ChevronsUpDown, Hash, LockKeyhole, SquarePen, Plus, X } from 'lucide-react'
import Link from 'next/link'
import { Suspense } from 'react'

import { actors, directory, previewing, spaceSession, unread, viewerActor } from '@/app/spazi/[space]/workspace'
import { AccountPopover } from '@/components/account/account-popover'
import { Brand } from '@/components/brand'
import { SpaceSwitch } from '@/components/spaces/space-switch'
import { Avatar } from '@/components/ui/avatar'
import { LiveUpdates } from '@/components/ui/live-updates'
import { RegionError } from '@/components/ui/region-error'
import { boardDeployment } from '@/lib/board/connection'
import { mayOpenChannel } from '@/lib/channels/policy'
import { isOpen } from '@/lib/spaces/access'
import { accessPath, agentSettingsPath, SPACES, channelPath, personPath } from '@/lib/spaces/routes'
import type { WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'

import { destinations, PAGES } from './destinations'
import { NewChannelButton } from './new-channel'
import { SidebarCommands, SidebarPeopleButton } from './sidebar-commands'
import { NavLink, SidebarLink } from './sidebar-nav'
import { CollapseSidebarButton } from './sidebar-toggle'
import { AccountSkeleton, ChannelsSkeleton, PeopleSkeleton, SpaceMenuSkeleton } from './skeletons'
import { NAVIGATION, OPEN_SPACE_ONLY, SidebarHeader } from './workspace-frame'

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

export const SidebarSkeleton = () => (
  <>
    <SidebarHeader>
      <Brand />
      <HideSidebar />
    </SidebarHeader>
    <div className="min-h-0 flex-1 space-y-5 overflow-hidden px-3 pb-5">
      <SpaceMenuSkeleton />
      <ChannelsSkeleton />
      <PeopleSkeleton />
    </div>
    <div className="safe-bottom border-sidebar-border mt-auto shrink-0 border-t px-3 pt-2.5">
      <AccountSkeleton />
    </div>
  </>
)

export const Sidebar = ({ space }: { space: string }) => (
  <>
    <SidebarHeader>
      <SidebarLink href={SPACES} aria-label="T-Board, torna alla Home">
        <Brand />
      </SidebarLink>
      <HideSidebar />
    </SidebarHeader>
    <div className="shrink-0 px-3 pb-2">
      <div className="mb-2">
        <Suspense fallback={<SpaceMenuSkeleton />}>
          <SidebarSpaces space={space} />
        </Suspense>
      </div>
      <div className={OPEN_SPACE_ONLY}>
        <SidebarCommands actors={actors(space)} directory={directory(space)} readOnly={previewing(space)} />
        <Suspense fallback={<Destinations space={space} readOnly={false} />}>
          {previewing(space).then((readOnly) => (
            <Destinations space={space} readOnly={readOnly} />
          ))}
        </Suspense>
      </div>
      <Suspense fallback={null}>
        <AccessLink space={space} />
      </Suspense>
    </div>

    <div className={cn('scroll-pane space-y-5 px-3 pt-2 pb-5', OPEN_SPACE_ONLY)}>
      <section aria-label="Canali" className="border-sidebar-border border-t pt-3">
        <div className="mb-1 flex h-7 items-center justify-between pl-2.5">
          <h2 className="eyebrow">Canali</h2>
          <Suspense fallback={null}>
            <NewChannelAction space={space} />
          </Suspense>
        </div>
        <Suspense fallback={<ChannelsSkeleton />}>
          <ChannelList space={space} />
        </Suspense>
      </section>
      <Suspense fallback={<PeopleSkeleton />}>
        <PeopleSection space={space} agents />
      </Suspense>
      <Suspense fallback={<PeopleSkeleton />}>
        <PeopleSection space={space} agents={false} />
      </Suspense>
    </div>

    <div className="safe-bottom border-sidebar-border mt-auto shrink-0 border-t px-3 pt-2.5">
      <Suspense fallback={null}>
        <OpenSpaceUpdates space={space} />
      </Suspense>
      <Suspense fallback={<AccountSkeleton />}>
        <AccountFooter space={space} />
      </Suspense>
    </div>
  </>
)

const Destinations = ({ space, readOnly }: { space: string; readOnly: boolean }) =>
  destinations(space, readOnly).map(({ key, title, icon: Icon, href }) => (
    <NavLink key={key} href={href} exact={key === 'persone'} className="nav-item font-medium">
      <Icon />
      {title}
      {key === 'posta' && (
        <RegionError>
          <Suspense fallback={null}>
            <UnreadBadge space={space} />
          </Suspense>
        </RegionError>
      )}
    </NavLink>
  ))

const mayBePrivate = async (slug: string) => {
  const { space } = await spaceSession(slug)
  return mayOpenChannel(space.side, true)
}

const NewChannelAction = async ({ space }: { space: string }) =>
  !(await previewing(space)) && (
    <NewChannelButton mayBePrivate={mayBePrivate(space)} className="icon-btn size-7" aria-label="Nuovo canale" title="Nuovo canale">
      <Plus />
    </NewChannelButton>
  )

const SidebarSpaces = async ({ space }: { space: string }) => {
  const { member, space: current } = await spaceSession(space)
  return (
    <div data-space-closed={isOpen(current) ? undefined : ''}>
      <SpaceSwitch me={member} current={current} className="hover:bg-sidebar-accent w-full" />
    </div>
  )
}

const OpenSpaceUpdates = async ({ space }: { space: string }) => {
  const { space: current } = await spaceSession(space)
  return isOpen(current) && <LiveUpdates space={space} />
}

const AccessLink = async ({ space }: { space: string }) => {
  const session = await spaceSession(space)
  if (session.preview || !session.space.manager) {
    return null
  }
  const { icon: Icon, title } = PAGES.accessi
  return (
    <NavLink href={accessPath(space)} className="nav-item font-medium">
      <Icon />
      {title}
    </NavLink>
  )
}

const ChannelList = async ({ space }: { space: string }) => {
  const { channels } = await directory(space)
  return channels.map((item) => (
    <NavLink
      key={item.name}
      href={channelPath(space, item.name)}
      intent
      className="nav-item has-[[data-unread]]:text-foreground has-[[data-unread]]:font-semibold"
    >
      {item.isPrivate ? <LockKeyhole className="size-4" aria-label="Privato" /> : <Hash aria-hidden />}
      <span className="truncate">{item.name}</span>
      <RegionError>
        <Suspense fallback={null}>
          <UnreadDot space={space} channel={item.name} />
        </Suspense>
      </RegionError>
    </NavLink>
  ))
}

const UnreadDot = async ({ space, channel }: { space: string; channel: string }) => {
  const { channels } = await unread(space)
  if (!channels.includes(channel)) {
    return null
  }
  return (
    <span data-unread className="bg-primary ml-auto size-1.5 shrink-0 rounded-full">
      <span className="sr-only">Da leggere</span>
    </span>
  )
}

const UnreadBadge = async ({ space }: { space: string }) => {
  const summary = await unread(space)
  if (!summary.count) {
    return null
  }
  return (
    <span className="bg-primary ml-auto min-w-5 rounded-md px-1.5 text-center text-xs leading-5 font-semibold text-white">
      {summary.count}
      {summary.more && '+'}
      <span className="sr-only"> non letti</span>
    </span>
  )
}

interface PeopleSectionProps {
  space: string
  agents: boolean
}

const PeopleSection = async ({ space, agents }: PeopleSectionProps) => {
  const title = agents ? 'Agenti' : 'Persone'
  const [people, session] = await Promise.all([members({ space, agents }), spaceSession(space)])
  const connect = agents && !session.preview && session.space.canConnect
  if (!people.length && !connect) {
    return null
  }
  const write = agents ? 'Scrivi a un agente' : 'Scrivi a una persona'
  const more = people.length > 5
  const label = agents ? 'Tutti gli agenti' : 'Tutte le persone'
  return (
    <section aria-label={title} className="relative">
      <details open className="group/people">
        <summary className="eyebrow flex cursor-pointer items-center gap-2 px-2.5 py-2 pr-9">
          {agents ? 'Task per agente' : 'Task per persona'} {people.length}
          <ChevronRight aria-hidden className="ml-auto size-4 group-open/people:rotate-90" />
        </summary>
        {people.length > 0 && (
          <>
            <PeopleLinks space={space} people={people} />
            <SidebarPeopleButton
              people={{ scope: agents ? 'agents' : 'people', actors: actors(space) }}
              directory={directory(space)}
              readOnly={previewing(space)}
              scheduledFiles={boardDeployment().scheduledFiles}
              className={more ? 'nav-item text-sidebar-muted w-full text-[13px]' : 'icon-btn absolute top-0 right-0'}
              title={more ? label : write}
            >
              {more ? label : <SquarePen size={15} />}
            </SidebarPeopleButton>
          </>
        )}
        {connect && <ConnectAgentLink space={space} />}
      </details>
    </section>
  )
}

const ConnectAgentLink = ({ space }: { space: string }) => (
  <Link href={`${agentSettingsPath(space)}&collega=1`} className="nav-item text-sidebar-muted text-[13px]">
    <span className="border-input grid size-6 shrink-0 place-items-center rounded-lg border border-dashed">
      <Plus size={14} />
    </span>{' '}
    Collega agente
  </Link>
)

const members = async ({ space, agents }: PeopleSectionProps) => {
  const everyone = await actors(space)
  return everyone.filter((actor) => (actor.kind !== 'human') === agents)
}

const PeopleLinks = async ({ space, people }: { space: string; people: WorkspaceActor[] }) => {
  const viewer = await viewerActor(space)
  return (
    <div className="[&>:nth-child(n+6):not([aria-current])]:hidden">
      {people.map((actor) => (
        <NavLink key={actor.handle} href={personPath(space, actor.handle)} className="nav-item" title={`Task di @${actor.handle}`}>
          <Avatar {...actor} size="sm" />
          <span className="truncate">{actor.name}</span>
          {actor.via !== undefined && <span className="text-sidebar-muted ml-auto min-w-0 truncate text-xs">@{actor.via}</span>}
          {actor.role !== undefined && <span className="text-sidebar-muted ml-auto truncate text-xs">{actor.role}</span>}
          {actor.handle === viewer.handle && <span className="text-sidebar-muted ml-auto text-xs">Tu</span>}
        </NavLink>
      ))}
    </div>
  )
}

const AccountFooter = async ({ space }: { space: string }) => {
  const [{ member }, viewer] = await Promise.all([spaceSession(space), viewerActor(space)])
  return (
    <AccountPopover
      handle={viewer.handle}
      isAdmin={member.isAdmin}
      agentsHref={agentSettingsPath(space)}
      side="top"
      align="start"
      trigger={
        <PopoverTrigger title="Menu account" className="nav-item gap-2.5 py-1.5 pr-3 pl-2">
          <span className="sr-only">Menu account</span>
          <Avatar {...viewer} />
          <span className="text-foreground min-w-0 flex-1 truncate text-[14px] font-semibold">{viewer.name}</span>
          <ChevronsUpDown />
        </PopoverTrigger>
      }
    />
  )
}
