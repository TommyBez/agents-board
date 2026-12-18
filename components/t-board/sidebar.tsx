import 'server-only'
import { Suspense } from 'react'
import Link from 'next/link'
import { PopoverTrigger } from '@ui-sdk/react/popover'
import { ArrowLeftRight, ChevronRight, ChevronsUpDown, Hash, LockKeyhole, Plus, X } from 'lucide-react'
import { actors, directory, unread, viewerActor, workspaceSession } from '@/app/(interno)/workspace'
import { Brand } from '@/components/brand'
import { AccountPopover } from '@/components/account/account-popover'
import { Avatar } from '@/components/ui/avatar'
import { RegionError } from '@/components/ui/region-error'
import { LiveUpdates } from '@/components/ui/live-updates'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { boardDeployment } from '@/lib/board/connection'
import { channelPath, HOME_PATH, personPath } from '@/lib/channels/routes'
import { SPACES } from '@/lib/spaces/routes'
import { DESTINATIONS } from './destinations'
import { NewChannelButton } from './new-channel'
import { SidebarCommands, SidebarPeopleButton } from './sidebar-commands'
import { NavLink, SidebarLink } from './sidebar-nav'
import { AccountSkeleton, ChannelsSkeleton, PeopleSkeleton } from './skeletons'
import { NAVIGATION, SidebarHeader } from './workspace-frame'

export function Sidebar() {
  return (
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
      </SidebarHeader>
      <div className="shrink-0 px-3 pb-2">
        <Link href={SPACES} className="mb-2 flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-sm font-medium hover:bg-sidebar-accent">
          <LockKeyhole size={15} aria-hidden /> Interno
          <span className="ml-auto flex items-center gap-1.5 text-xs text-primary">
            Spazi <ArrowLeftRight size={14} aria-hidden />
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
      </div>

      <div className="scroll-pane space-y-5 px-3 pt-2 pb-5">
        <section aria-label="Canali" className="border-t border-sidebar-border pt-3">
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

      <div className="safe-bottom shrink-0 border-t border-sidebar-border px-3 pt-2.5">
        <div className="flex min-h-6 items-center px-2.5">
          <LiveUpdates />
        </div>
        <Suspense fallback={<AccountSkeleton />}>
          <AccountFooter />
        </Suspense>
      </div>
    </>
  )
}

async function ChannelList() {
  const { channels } = await directory()
  return channels.map((item) => (
    <NavLink
      key={item.path}
      href={channelPath(item.path)}
      intent
      className="nav-item has-[[data-unread]]:font-semibold has-[[data-unread]]:text-foreground"
    >
      {item.isPrivate ? <LockKeyhole className="size-4" aria-label="Privato" /> : <Hash aria-hidden />}
      <span className="truncate">{item.path}</span>
      <RegionError>
        <Suspense fallback={null}>
          <UnreadDot channel={item.path} />
        </Suspense>
      </RegionError>
    </NavLink>
  ))
}

async function UnreadDot({ channel }: { channel: string }) {
  if (!(await unread()).channels.includes(channel)) return null
  return (
    <span data-unread className="ml-auto size-1.5 shrink-0 rounded-full bg-primary">
      <span className="sr-only">Da leggere</span>
    </span>
  )
}

async function UnreadBadge() {
  const summary = await unread()
  if (!summary.count) return null
  return (
    <span className="ml-auto min-w-5 rounded-md bg-primary px-1.5 text-center text-xs leading-5 font-semibold text-white">
      {summary.count}
      {summary.more && '+'}
      <span className="sr-only"> non letti</span>
    </span>
  )
}

function PeopleSection({ agents }: { agents: boolean }) {
  const title = agents ? 'Agenti' : 'Persone'
  return (
    <section aria-label={title}>
      <h2 className="mb-1">
        <SidebarPeopleButton
          people={{ scope: agents ? 'agents' : 'people', actors: actors() }}
          directory={directory()}
          scheduledFiles={boardDeployment().scheduledFiles}
          className="eyebrow flex min-h-8 w-full items-center gap-2 rounded-md pr-3 pl-2.5 hover:bg-sidebar-accent hover:text-foreground"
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
        <Link href={ACCOUNT_PATHS.agents} className="nav-item text-[13px] text-sidebar-muted">
          <span className="grid size-6 shrink-0 place-items-center rounded-lg border border-dashed border-input">
            <Plus size={14} />
          </span>{' '}
          Collega agente
        </Link>
      )}
    </section>
  )
}

async function members(agents: boolean) {
  return (await actors()).filter((actor) => (actor.kind !== 'human') === agents)
}

async function PeopleCount({ agents }: { agents: boolean }) {
  return <span className="text-[11px] font-normal tracking-normal tabular-nums">{(await members(agents)).length}</span>
}

async function PeopleLinks({ agents }: { agents: boolean }) {
  const [people, viewer] = await Promise.all([members(agents), viewerActor()])
  return (
    <div className="[&>:nth-child(n+6):not([aria-current])]:hidden">
      {people.map((actor) => (
        <NavLink key={actor.handle} href={personPath(actor.handle)} className="nav-item" title={`Task di @${actor.handle}`}>
          <Avatar {...actor} size="sm" />
          <span className="truncate">{actor.name}</span>
          {actor.via && <span className="ml-auto min-w-0 truncate text-xs text-sidebar-muted">@{actor.via}</span>}
          {actor.role && <span className="ml-auto truncate text-xs text-sidebar-muted">{actor.role}</span>}
          {actor.handle === viewer.handle && <span className="ml-auto text-xs text-sidebar-muted">Tu</span>}
        </NavLink>
      ))}
    </div>
  )
}

async function AccountFooter() {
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
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-foreground">{viewer.name}</span>
          <ChevronsUpDown />
        </PopoverTrigger>
      }
    />
  )
}
