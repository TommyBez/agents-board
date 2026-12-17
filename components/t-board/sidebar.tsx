'use client'

import Link from 'next/link'
import { useShortcutHint } from '@ui-sdk/react/shortcuts'
import { PopoverTrigger } from '@ui-sdk/react/popover'
import {
  ArrowLeftRight,
  ChevronRight,
  ChevronsUpDown,
  Hash,
  LockKeyhole,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { Brand } from '@/components/brand'
import { AccountPopover } from '@/components/account/account-popover'
import { Avatar } from '@/components/ui/avatar'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { channelPath, HOME_PATH } from '@/lib/channels/routes'
import { SPACES } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'
import { ActorAvatar, ActorName } from './author'
import { useEnvironment } from './environment'
import { DESTINATIONS, useRoute, VIEWS } from './navigation'
import { useOverlays } from './overlays'
import { ChannelsSkeleton } from './skeletons'
import { useDirectory, useInbox } from './workspace-data'
import { SidebarHeader } from './workspace-frame'

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { viewer, isAdmin, activity } = useEnvironment()
  const { channel, view, actor: persona, go } = useRoute()
  const { search, newChannel, showPeople } = useOverlays()
  const { channels, actors } = useDirectory()
  const inbox = useInbox('unread')
  const unread = inbox.denied ? [] : inbox.items
  const hint = useShortcutHint('mod+k')
  const inChannel = VIEWS[view].pane === 'channel'
  return (
    <>
      <SidebarHeader>
        <Link href={HOME_PATH} aria-label="T-Board, torna al canale generale" onClick={onNavigate}>
          <Brand />
        </Link>
        {onNavigate && (
          <button className="icon-btn" type="button" aria-label="Chiudi navigazione" onClick={onNavigate}>
            <X />
          </button>
        )}
      </SidebarHeader>
      <div className="shrink-0 px-3 pb-2">
        <Link
          href={SPACES}
          onClick={onNavigate}
          className="mb-2 flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-sm font-medium hover:bg-sidebar-accent"
        >
          <LockKeyhole size={15} aria-hidden /> Interno
          <span className="ml-auto flex items-center gap-1.5 text-xs text-primary">
            Spazi <ArrowLeftRight size={14} aria-hidden />
          </span>
        </Link>
        <button
          type="button"
          aria-keyshortcuts={hint.ariaKeyshortcuts}
          onClick={() => search()}
          className="mb-4 flex h-9 w-full items-center gap-2 rounded-lg border border-sidebar-border bg-card px-2.5 text-sm text-muted-foreground shadow-[0_1px_2px_#10255308] hover:border-input hover:text-foreground"
        >
          <Search size={16} />
          <span>Cerca</span>
          <kbd className="kbd ml-auto" aria-hidden>
            {hint.text}
          </kbd>
        </button>
        {DESTINATIONS.map(({ key, title, icon: Icon }) => (
          <button
            type="button"
            key={key}
            className="nav-item font-medium"
            aria-current={view === key && !persona ? 'page' : undefined}
            onClick={() => {
              go(key)
              onNavigate?.()
            }}
          >
            <Icon />
            {title}
            {key === 'posta' && unread.length > 0 && (
              <span className="ml-auto min-w-5 rounded-md bg-primary px-1.5 text-center text-xs leading-5 font-semibold text-white">
                {unread.length}
                {inbox.more && '+'}
                <span className="sr-only"> non letti</span>
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="scroll-pane space-y-5 px-3 pt-2 pb-5">
        <section aria-label="Canali" className="border-t border-sidebar-border pt-3">
          <div className="mb-1 flex h-7 items-center justify-between pl-2.5">
            <h2 className="eyebrow">Canali</h2>
            <button type="button" className="icon-btn size-7" aria-label="Nuovo canale" title="Nuovo canale" onClick={newChannel}>
              <Plus />
            </button>
          </div>
          {!channels && <ChannelsSkeleton />}
          {channels?.map((item) => {
            const active = inChannel && item.path === channel
            const hasUnread = unread.some(({ first }) => first.channel === item.path)
            return (
              <Link
                key={item.path}
                href={channelPath(item.path)}
                onClick={onNavigate}
                className={cn('nav-item', hasUnread && 'font-semibold text-foreground')}
                aria-current={active ? 'page' : undefined}
              >
                {item.isPrivate ? <LockKeyhole className="size-4" aria-label="Privato" /> : <Hash aria-hidden />}
                <span className="truncate">{item.path}</span>
                {hasUnread && (
                  <span className="ml-auto size-1.5 shrink-0 rounded-full bg-primary">
                    <span className="sr-only">Da leggere</span>
                  </span>
                )}
              </Link>
            )
          })}
        </section>
        {['Agenti', 'Persone'].map((title) => {
          const agents = title === 'Agenti'
          const members = actors.filter((actor) => (actor.kind !== 'human') === agents)
          const visible = members.slice(0, 5)
          const selected = members.find((actor) => actor.handle === persona)
          if (selected && !visible.includes(selected)) visible.push(selected)
          return (
            <section key={title} aria-label={title}>
              <h2 className="mb-1">
                <button
                  type="button"
                  className="eyebrow flex min-h-8 w-full items-center gap-2 rounded-md pr-3 pl-2.5 hover:bg-sidebar-accent hover:text-foreground"
                  aria-haspopup="dialog"
                  title={agents ? 'Tutti gli agenti' : 'Tutte le persone'}
                  onClick={() => showPeople(agents ? 'agents' : 'people')}
                >
                  {title}
                  <span className="text-[11px] font-normal tracking-normal tabular-nums">{members.length}</span>
                  <ChevronRight className="ml-auto size-3.5" aria-hidden />
                </button>
              </h2>
              {visible.map((actor) => (
                <button
                  key={actor.handle}
                  className="nav-item"
                  type="button"
                  title={`Task di @${actor.handle}`}
                  aria-current={persona === actor.handle ? 'page' : undefined}
                  onClick={() => {
                    go('progetti', { actor: actor.handle })
                    onNavigate?.()
                  }}
                >
                  <Avatar {...actor} size="sm" />
                  <span className="truncate">{actor.name}</span>
                  {actor.via && <span className="ml-auto min-w-0 truncate text-xs text-sidebar-muted">@{actor.via}</span>}
                  {actor.role && <span className="ml-auto truncate text-xs text-sidebar-muted">{actor.role}</span>}
                  {actor.handle === viewer && <span className="ml-auto text-xs text-sidebar-muted">Tu</span>}
                </button>
              ))}
              {agents && (
                <Link href={ACCOUNT_PATHS.agents} className="nav-item text-[13px] text-sidebar-muted" onClick={onNavigate}>
                  <span className="grid size-6 shrink-0 place-items-center rounded-lg border border-dashed border-input">
                    <Plus size={14} />
                  </span>{' '}
                  Collega agente
                </Link>
              )}
            </section>
          )
        })}
      </div>

      <div className="safe-bottom shrink-0 border-t border-sidebar-border px-3 pt-2.5">
        <AccountPopover
          handle={viewer}
          isAdmin={isAdmin}
          side="top"
          align="start"
          trigger={
            <PopoverTrigger title="Menu account" className="nav-item gap-2.5 py-1.5 pr-3 pl-2">
              <span className="sr-only">Menu account</span>
              <ActorAvatar handle={viewer} kind="human" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold text-foreground">
                  <ActorName handle={viewer} />
                </span>
                <span className="flex items-center gap-1.5 text-xs text-sidebar-muted">
                  <span className={cn('size-1.5 rounded-full', activity === 'live' ? 'bg-emerald-500' : 'bg-amber-500')} />
                  {activity === 'live' ? 'In tempo reale' : activity === 'offline' ? 'Riconnessione…' : 'Connessione…'}
                </span>
              </span>
              <ChevronsUpDown />
            </PopoverTrigger>
          }
        />
      </div>
    </>
  )
}
