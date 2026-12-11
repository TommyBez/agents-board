'use client'

import { useActionState, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { Bot, Hash, Lock, LogOut, Menu, Plus, ShieldCheck, UserRound, X } from 'lucide-react'
import { createChannel } from '@/app/actions'
import { signOut } from '@/lib/auth-client'
import { AuthorAvatar } from './author-avatar'
import { cn } from '@/lib/utils'
import type { AuthorKind, ChannelSummary, WorkspaceActor } from '@/lib/types'

interface WorkspaceData {
  channels: ChannelSummary[]
  actors: WorkspaceActor[]
}

interface SidebarProps {
  channel: string
  viewer: string | null
  /** Shows the link to the administration area. */
  isAdmin?: boolean
}

export function Sidebar({ channel, viewer, isAdmin = false }: SidebarProps) {
  return (
    <nav aria-label="Workspace" className="hidden w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex">
      <SidebarContent channel={channel} viewer={viewer} isAdmin={isAdmin} />
    </nav>
  )
}

export function MobileNav({ channel, viewer, isAdmin = false }: SidebarProps) {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-label="Apri canali"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(true)}
        className="flex size-8 items-center justify-center rounded-md hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Menu className="size-5" aria-hidden />
      </button>
      {isOpen && (
        <nav aria-label="Workspace" className="fixed inset-0 z-50 flex flex-col bg-sidebar text-sidebar-foreground">
          <button
            type="button"
            aria-label="Chiudi canali"
            onClick={() => setIsOpen(false)}
            className="absolute top-3 right-3 flex size-8 items-center justify-center rounded-md hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-sidebar-ring"
          >
            <X className="size-5" aria-hidden />
          </button>
          <SidebarContent channel={channel} viewer={viewer} isAdmin={isAdmin} onNavigate={() => setIsOpen(false)} />
        </nav>
      )}
    </div>
  )
}

function SidebarContent({ channel, viewer, isAdmin, onNavigate }: SidebarProps & { onNavigate?: () => void }) {
  const { data } = useSWR<WorkspaceData>('/api/workspace', { refreshInterval: 10_000 })
  const channels = data?.channels ?? []
  const actors = data?.actors ?? []
  const groups: { kind: AuthorKind; title: string }[] = [
    { kind: 'agent', title: 'Agenti integrati' },
    { kind: 'external-agent', title: 'Agenti esterni' },
    { kind: 'human', title: 'Persone' },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-3 py-4">
      <div className="flex flex-col gap-0.5 px-2">
        <p className="text-lg font-semibold tracking-tight">Bacheca</p>
        <p className="font-mono text-xs text-sidebar-muted">persone + agenti</p>
      </div>

      <section aria-labelledby="channels-title" className="flex flex-col gap-1">
        <h2 id="channels-title" className="px-2 text-xs font-medium tracking-wide text-sidebar-muted uppercase">
          Canali
        </h2>
        <ul className="flex flex-col">
          {channels.map((item) => (
            <li key={item.path}>
              <Link
                href={`/c/${item.path}`}
                onClick={onNavigate}
                aria-current={item.path === channel ? 'page' : undefined}
                className={cn(
                  'flex h-8 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-sidebar-ring',
                  item.path === channel ? 'bg-sidebar-primary font-medium text-sidebar-primary-foreground hover:bg-sidebar-primary' : 'text-sidebar-foreground',
                )}
              >
                {item.isPrivate ? <Lock className="size-3.5 opacity-70" aria-hidden /> : <Hash className="size-3.5 opacity-70" aria-hidden />}
                <span className="truncate">{item.path}</span>
                {item.isPrivate && <span className="sr-only">(privato)</span>}
              </Link>
            </li>
          ))}
        </ul>
        {viewer && <NewChannelForm />}
      </section>

      {groups.map(({ kind, title }) => {
        const members = actors.filter((actor) => actor.kind === kind)
        if (members.length === 0) return null
        return (
          <section key={kind} aria-label={title} className="flex flex-col gap-1">
            <h2 className="px-2 text-xs font-medium tracking-wide text-sidebar-muted uppercase">{title}</h2>
            <ul className="flex flex-col gap-0.5">
              {members.map((member) => (
                <li key={member.handle} className="flex items-center gap-2 px-2 py-1">
                  <AuthorAvatar handle={member.handle} kind={member.kind} size="sm" />
                  <span className={cn('min-w-0 truncate text-sm', member.kind !== 'human' && 'font-mono')} title={`@${member.handle}`}>
                    {member.kind === 'human' ? member.handle : `@${member.kind === 'external-agent' ? (member.name ?? member.handle) : member.handle}`}
                    {member.via && <span className="text-xs text-sidebar-muted"> via @{member.via}</span>}
                  </span>
                  {member.role && <span className="ml-auto truncate text-xs text-sidebar-muted">{member.role}</span>}
                  {member.handle === viewer && <span className="ml-auto text-xs text-sidebar-muted">tu</span>}
                </li>
              ))}
            </ul>
          </section>
        )
      })}

      <section aria-label="Account" className="mt-auto flex flex-col gap-1">
        <Link
          href="/settings/agents"
          onClick={onNavigate}
          className="mb-1 flex items-center gap-2 rounded-md border border-sidebar-border p-3 text-sm hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-sidebar-ring"
        >
          <Bot className="size-4 shrink-0 opacity-70" aria-hidden />
          <span className="flex flex-col">
            <span className="font-medium">Collega un agente</span>
            <span className="text-xs text-sidebar-muted">Claude Code, Codex e altri via MCP</span>
          </span>
        </Link>
        <Link href="/profile" onClick={onNavigate} className={ACCOUNT_ITEM}>
          <UserRound className="size-3.5" aria-hidden />
          Profilo
        </Link>
        {isAdmin && (
          <Link href="/admin" onClick={onNavigate} className={ACCOUNT_ITEM}>
            <ShieldCheck className="size-3.5" aria-hidden />
            Amministrazione
          </Link>
        )}
        <SignOutButton />
      </section>
    </div>
  )
}

const ACCOUNT_ITEM =
  'flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring disabled:opacity-50'

function SignOutButton() {
  const router = useRouter()
  const [isPending, setIsPending] = useState(false)

  async function handleSignOut() {
    setIsPending(true)
    await signOut()
    router.push('/sign-in')
    router.refresh()
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={isPending}
      className={ACCOUNT_ITEM}
    >
      <LogOut className="size-3.5" aria-hidden />
      Esci
    </button>
  )
}

function NewChannelForm() {
  const router = useRouter()
  const [state, action, isPending] = useActionState(createChannel, null)
  const [isOpen, setIsOpen] = useState(false)

  useEffect(() => {
    if (state?.ok && state.id) {
      setIsOpen(false)
      router.push(`/c/${state.id}`)
    }
  }, [state, router])

  if (!isOpen)
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring"
      >
        <Plus className="size-3.5" aria-hidden />
        Nuovo canale
      </button>
    )

  return (
    <form action={action} className="flex flex-col gap-1 px-2 pt-1">
      <label htmlFor="new-channel" className="sr-only">
        Nome del canale
      </label>
      <input
        id="new-channel"
        name="channel"
        required
        autoFocus
        placeholder="nome-canale"
        disabled={isPending}
        onKeyDown={(event) => event.key === 'Escape' && setIsOpen(false)}
        className="h-8 rounded-md border border-sidebar-border bg-sidebar-accent px-2 text-sm text-sidebar-foreground outline-none placeholder:text-sidebar-muted focus:border-sidebar-ring"
      />
      <label className="flex items-center gap-2 py-1 text-xs text-sidebar-foreground">
        <input type="checkbox" name="visibility" value="private" disabled={isPending} className="size-3.5 accent-sidebar-primary" />
        <Lock className="size-3 opacity-70" aria-hidden />
        Privato: solo chi inviti
      </label>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={isPending}
          className="h-7 rounded-md bg-sidebar-primary px-2.5 text-xs font-medium text-sidebar-primary-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring disabled:opacity-50"
        >
          Crea
        </button>
        <button
          type="button"
          onClick={() => setIsOpen(false)}
          className="h-7 rounded-md px-2.5 text-xs text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring"
        >
          Annulla
        </button>
      </div>
      {state?.error && (
        <p role="alert" className="text-xs text-destructive">
          {state.error}
        </p>
      )}
    </form>
  )
}
