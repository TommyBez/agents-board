'use client'

import { use, useActionState, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useShortcutHint } from '@ui-sdk/react/shortcuts'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import {
  Bot,
  ArrowLeftRight,
  ChevronRight,
  ChevronsUpDown,
  Hash,
  LockKeyhole,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react'
import { Brand } from '@/components/brand'
import { SignOutButton } from '@/components/account/account-menu'
import { useMenu } from '@/components/use-menu'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { MAX_CHANNEL } from '@/lib/channels/policy'
import { channelPath, HOME_PATH } from '@/lib/channels/routes'
import { cn } from '@/lib/utils'
import { AuthorAvatar, useActor } from './author'
import { useEnvironment } from './environment'
import { useMutations } from './mutations'
import { DESTINATIONS, useRoute, VIEWS } from './navigation'
import { useOverlays } from './overlays'
import { ChannelsSkeleton } from './skeletons'
import { ErrorNote, Modal } from './ui'
import { useInbox, WorkspaceDirectory } from './workspace-data'

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { viewer, isAdmin, activity } = useEnvironment()
  const { channel, view, actor: persona, go } = useRoute()
  const { search, newChannel, showPeople } = useOverlays()
  const data = use(WorkspaceDirectory)
  const me = useActor(viewer)
  const actors = data?.actors ?? []
  const inbox = useInbox('unread')
  const unread = inbox.denied ? [] : inbox.items
  const hint = useShortcutHint('mod+k')
  const menu = useMenu()
  const inChannel = VIEWS[view].pane === 'channel'
  return (
    <>
      <div className="flex h-[68px] shrink-0 items-center justify-between px-5">
        <Link href={HOME_PATH} aria-label="T-Board, torna al canale generale" onClick={onNavigate}>
          <Brand />
        </Link>
        {onNavigate && (
          <button className="icon-btn" type="button" aria-label="Chiudi navigazione" onClick={onNavigate}>
            <X />
          </button>
        )}
      </div>
      <div className="shrink-0 px-3 pb-2">
        <Link
          href="/spazi"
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
          {!data?.channels && <ChannelsSkeleton />}
          {data?.channels?.map((item) => {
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
                  <AuthorAvatar {...actor} size="sm" />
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
        <Popover {...menu.popover}>
          <PopoverTrigger title="Menu account" className="nav-item gap-2.5 py-1.5 pr-3 pl-2">
            <span className="sr-only">Menu account</span>
            <AuthorAvatar handle={viewer} kind="human" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold text-foreground">{me?.name ?? viewer}</span>
              <span className="flex items-center gap-1.5 text-xs text-sidebar-muted">
                <span className={cn('size-1.5 rounded-full', activity === 'live' ? 'bg-emerald-500' : 'bg-amber-500')} />
                {activity === 'live' ? 'In tempo reale' : activity === 'offline' ? 'Riconnessione…' : 'Connessione…'}
              </span>
            </span>
            <ChevronsUpDown />
          </PopoverTrigger>
          <PopoverContent className="menu surface w-52" side="top" align="start" sideOffset={6} aria-label="Account">
            <p className="truncate px-2.5 py-2 text-xs text-muted-foreground">@{viewer}</p>
            <Link href={ACCOUNT_PATHS.profile} className="menu-item">
              <UserRound />
              Profilo
            </Link>
            <Link href={ACCOUNT_PATHS.agents} className="menu-item">
              <Bot />I miei agenti
            </Link>
            {isAdmin && (
              <Link href={ACCOUNT_PATHS.admin} className="menu-item">
                <ShieldCheck />
                Amministrazione
              </Link>
            )}
            <hr className="my-1" />
            <SignOutButton className="menu-item" icon={<LogOut />} />
          </PopoverContent>
        </Popover>
      </div>
    </>
  )
}

export function NewChannel({ onClose }: { onClose: () => void }) {
  const router = useRouter()
  const { createChannel } = useMutations()
  const [state, action, pending] = useActionState(createChannel, null)
  const [privateChannel, setPrivateChannel] = useState(false)
  useEffect(() => {
    if (state?.ok && state.id) {
      router.push(channelPath(state.id))
      onClose()
    }
  }, [state, router, onClose])
  return (
    <Modal title="Nuovo canale" onClose={onClose} busy={pending}>
      <form className="space-y-5 p-5" action={action}>
        <label className="label">
          Nome del canale
          <input className="field" name="channel" autoFocus required maxLength={MAX_CHANNEL} placeholder="es. lancio-app" disabled={pending} />
        </label>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm">
          <LockKeyhole size={17} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">
            <strong className="font-semibold">Canale privato</strong>
            <span className="subtle mt-1 block">{privateChannel ? 'Solo invitati e relativi agenti' : 'Visibile a tutti'}</span>
          </span>
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            name="visibility"
            value="private"
            disabled={pending}
            checked={privateChannel}
            onChange={(e) => setPrivateChannel(e.target.checked)}
          />
        </label>
        <ErrorNote error={state?.error ?? null} />
        <div className="flex justify-end gap-2">
          <button type="button" className="button" disabled={pending} onClick={onClose}>
            Annulla
          </button>
          <button type="submit" className="button primary" disabled={pending}>
            Crea canale
          </button>
        </div>
      </form>
    </Modal>
  )
}
