import 'server-only'
import { PopoverTrigger } from '@ui-sdk/react/popover'
import { ArrowLeftRight, ChevronRight, ChevronsUpDown, Hash, KeyRound, LockKeyhole, Plus, X } from 'lucide-react'
import Link from 'next/link'
import { Suspense } from 'react'

import { actors, directory, unread, viewerActor, workspaceSession } from '@/app/(interno)/workspace'
import { AccountPopover } from '@/components/account/account-popover'
import { Brand } from '@/components/brand'
import { Avatar } from '@/components/ui/avatar'
import { LiveUpdates } from '@/components/ui/live-updates'
import { RegionError } from '@/components/ui/region-error'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { boardDeployment } from '@/lib/board/connection'
import { channelPath, HOME_PATH, personPath } from '@/lib/channels/routes'
import { INTERNAL } from '@/lib/spaces/identity'
import { pendingInvitations } from '@/lib/spaces/invitations'
import { invitationsWaiting } from '@/lib/spaces/model'
import { accessPath, SPACES } from '@/lib/spaces/routes'

import { DESTINATIONS } from './destinations'
import { NewChannelButton } from './new-channel'
import { SidebarCommands, SidebarPeopleButton } from './sidebar-commands'
import { NavLink, SidebarLink } from './sidebar-nav'
import { CollapseSidebarButton } from './sidebar-toggle'
import { AccountSkeleton, ChannelsSkeleton, PeopleSkeleton } from './skeletons'
import { NAVIGATION, SidebarHeader } from './workspace-frame'

export const Sidebar = () => (
  <>
    <SidebarHeader>
      <SidebarLink href={HOME_PATH} aria-label="T-Board, torna al canale generale">
        <Brand />
      </SidebarLink>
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
    </SidebarHeader>
    <div className="shrink-0 px-3 pb-2">
      <Link href={SPACES} className="hover:bg-sidebar-accent mb-2 flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-sm font-medium">
        <LockKeyhole size={15} aria-hidden /> Interno
        <span className="text-primary ml-auto flex items-center gap-1.5 text-xs">
          Spazi
          <Suspense fallback={null}>
            <InvitationsBadge />
          </Suspense>
          <ArrowLeftRight size={14} aria-hidden />
        </span>
      </Link>
      <SidebarCommands actors={actors()} directory={directory()} />
      {DESTINATIONS.map(({ key, title, icon: Icon, href }) => (
        <NavLink key={key} href={href} className="nav-item font-medium">
          <Icon />
          {title}
          {key === 'posta' && (
            <RegionError>
              <Suspense fallback={null}>
                <UnreadBadge />
              </Suspense>
            </RegionError>
          )}
        </NavLink>
      ))}
      <Suspense fallback={null}>
        <AccessLink />
      </Suspense>
    </div>

    <div className="scroll-pane space-y-5 px-3 pt-2 pb-5">
      <section aria-label="Canali" className="border-sidebar-border border-t pt-3">
        <div className="mb-1 flex h-7 items-center justify-between pl-2.5">
          <h2 className="eyebrow">Canali</h2>
          <NewChannelButton className="icon-btn size-7" aria-label="Nuovo canale" title="Nuovo canale">
            <Plus />
          </NewChannelButton>
        </div>
        <Suspense fallback={<ChannelsSkeleton />}>
          <ChannelList />
        </Suspense>
      </section>
      <PeopleSection agents />
      <PeopleSection agents={false} />
    </div>

    <div className="safe-bottom border-sidebar-border shrink-0 border-t px-3 pt-2.5">
      <LiveUpdates />
      <Suspense fallback={<AccountSkeleton />}>
        <AccountFooter />
      </Suspense>
    </div>
  </>
)

const InvitationsBadge = async () => {
  const { member } = await workspaceSession()
  const { length } = await pendingInvitations(member.userId)
  if (!length) {
    return null
  }
  return (
    <span className="bg-primary min-w-5 rounded-md px-1.5 text-center leading-5 font-semibold text-white">
      <span aria-hidden>{length}</span>
      <span className="sr-only">{invitationsWaiting(length)}</span>
    </span>
  )
}

const AccessLink = async () => {
  const { space } = await workspaceSession()
  if (!space.manager) {
    return null
  }
  return (
    <SidebarLink href={accessPath(INTERNAL)} className="nav-item font-medium">
      <KeyRound />
      Accessi
    </SidebarLink>
  )
}

const ChannelList = async () => {
  const { channels } = await directory()
  return channels.map((item) => (
    <NavLink
      key={item.name}
      href={channelPath(item.name)}
      intent
      className="nav-item has-[[data-unread]]:text-foreground has-[[data-unread]]:font-semibold"
    >
      {item.isPrivate ? <LockKeyhole className="size-4" aria-label="Privato" /> : <Hash aria-hidden />}
      <span className="truncate">{item.name}</span>
      <RegionError>
        <Suspense fallback={null}>
          <UnreadDot channel={item.name} />
        </Suspense>
      </RegionError>
    </NavLink>
  ))
}

const UnreadDot = async ({ channel }: { channel: string }) => {
  const { channels } = await unread()
  if (!channels.includes(channel)) {
    return null
  }
  return (
    <span data-unread className="bg-primary ml-auto size-1.5 shrink-0 rounded-full">
      <span className="sr-only">Da leggere</span>
    </span>
  )
}

const UnreadBadge = async () => {
  const summary = await unread()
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

const PeopleSection = ({ agents }: { agents: boolean }) => {
  const title = agents ? 'Agenti' : 'Persone'
  return (
    <section aria-label={title}>
      <h2 className="mb-1">
        <SidebarPeopleButton
          people={{ scope: agents ? 'agents' : 'people', actors: actors() }}
          directory={directory()}
          scheduledFiles={boardDeployment().scheduledFiles}
          className="eyebrow hover:bg-sidebar-accent hover:text-foreground flex min-h-8 w-full items-center gap-2 rounded-md pr-3 pl-2.5"
          title={agents ? 'Tutti gli agenti' : 'Tutte le persone'}
        >
          {title}
          <Suspense fallback={null}>
            <PeopleCount agents={agents} />
          </Suspense>
          <ChevronRight className="ml-auto size-3.5" aria-hidden />
        </SidebarPeopleButton>
      </h2>
      <Suspense fallback={<PeopleSkeleton />}>
        <PeopleLinks agents={agents} />
      </Suspense>
      {agents && (
        <Link href={ACCOUNT_PATHS.agents} className="nav-item text-sidebar-muted text-[13px]">
          <span className="border-input grid size-6 shrink-0 place-items-center rounded-lg border border-dashed">
            <Plus size={14} />
          </span>{' '}
          Collega agente
        </Link>
      )}
    </section>
  )
}

const members = async (agents: boolean) => {
  const everyone = await actors()
  return everyone.filter((actor) => (actor.kind !== 'human') === agents)
}

const PeopleCount = async ({ agents }: { agents: boolean }) => {
  const people = await members(agents)
  return <span className="text-[11px] font-normal tracking-normal tabular-nums">{people.length}</span>
}

const PeopleLinks = async ({ agents }: { agents: boolean }) => {
  const [people, viewer] = await Promise.all([members(agents), viewerActor()])
  return (
    <div className="[&>:nth-child(n+6):not([aria-current])]:hidden">
      {people.map((actor) => (
        <NavLink key={actor.handle} href={personPath(actor.handle)} className="nav-item" title={`Task di @${actor.handle}`}>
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

const AccountFooter = async () => {
  const [{ member }, viewer] = await Promise.all([workspaceSession(), viewerActor()])
  return (
    <AccountPopover
      handle={viewer.handle}
      isAdmin={member.isAdmin}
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
