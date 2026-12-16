'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import {
  Bot,
  Check,
  ChevronDown,
  ChevronsUpDown,
  CircleAlert,
  Copy,
  LayoutGrid,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { seen, submitSpaceForm, type Outcome } from '@/app/spazi/actions'
import { SignOutButton } from '@/components/account/account-menu'
import { useMenu } from '@/components/use-menu'
import { useBoardActivity } from '@/components/use-board-activity'
import { AuthorAvatar } from '@/components/t-board/author'
import { spacePath, spaceTitle, INTERNAL, SPACES, type SpaceOption } from '@/lib/spaces/model'
import { cn } from '@/lib/utils'

export function SpaceMenu({ items, current }: { items: SpaceOption[]; current?: SpaceOption }) {
  const menu = useMenu()
  return (
    <Popover {...menu.popover}>
      <PopoverTrigger className="flex min-h-10 min-w-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold hover:bg-muted">
        <span className="sr-only">Cambia spazio</span>
        <span className="truncate">{current ? spaceTitle(current) : 'Spazi'}</span>
        <ChevronsUpDown size={15} aria-hidden className="shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        className="menu surface max-h-[75dvh] w-[min(90vw,290px)] overflow-y-auto"
        side="bottom"
        align="start"
        sideOffset={6}
        aria-label="I tuoi spazi"
      >
        <Link href={SPACES} className="menu-item" onClick={menu.close}>
          <LayoutGrid />
          Tutti gli spazi
        </Link>
        {items.map((item) => (
          <Link className="menu-item" key={item.id} href={spacePath(item.path)} onClick={menu.close}>
            {item.id === INTERNAL ? <LockKeyhole /> : <span className="size-2.5 shrink-0 rounded-full bg-primary/70" />}
            <span className="min-w-0 flex-1 truncate">{spaceTitle(item)}</span>
            {current?.id === item.id && <Check />}
          </Link>
        ))}
      </PopoverContent>
    </Popover>
  )
}

export function ProfileMenu({ handle, name, admin, settings }: { handle: string; name: string; admin: boolean; settings: string }) {
  const menu = useMenu()
  return (
    <Popover {...menu.popover}>
      <PopoverTrigger className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl pl-1.5 pr-1 hover:bg-muted" aria-label="Menu account">
        <AuthorAvatar name={name} kind="human" handle={handle} size="sm" />
        <ChevronDown size={14} className="hidden sm:block" aria-hidden />
      </PopoverTrigger>
      <PopoverContent className="surface menu w-56" side="bottom" align="end" sideOffset={6} aria-label="Account">
        <p className="truncate px-2.5 py-2 text-xs text-muted-foreground">@{handle}</p>
        <Link href="/profile" className="menu-item">
          <UserRound />
          Profilo
        </Link>
        <Link href={settings} className="menu-item">
          <Bot />I miei agenti
        </Link>
        {admin && (
          <Link href="/admin" className="menu-item">
            <ShieldCheck />
            Amministrazione
          </Link>
        )}
        <SignOutButton icon={<LogOut />} className="menu-item" />
      </PopoverContent>
    </Popover>
  )
}

type FormProps = {
  intent: string
  path?: string
  values?: Record<string, string | number>
  children: ReactNode
  className?: string
  reset?: boolean
  replace?: boolean
  prepare?: (data: FormData) => void | false
  onSuccess?: () => void
  confirm?: string
}

export function SpaceForm({
  intent,
  path = '',
  values,
  children,
  className,
  reset = false,
  replace = false,
  onSuccess,
  prepare,
  confirm,
}: FormProps) {
  const router = useRouter()
  const [busy, begin] = useTransition()
  const [result, setResult] = useState<Outcome | null>(null)
  const pending = useRef(false)
  const [asking, ask] = useState(false)
  const [approved, approve] = useState(false)
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || pending.current) return
    if (confirm && !asking) {
      ask(true)
      return
    }
    if (confirm && !approved) return
    const form = e.currentTarget
    const body = new FormData(form, (e.nativeEvent as SubmitEvent).submitter)
    body.set('intent', intent)
    body.set('path', path)
    for (const [key, value] of Object.entries(values ?? {})) body.set(key, String(value))
    if (prepare?.(body) === false) return
    pending.current = true
    setResult(null)
    begin(async () => {
      const outcome = await submitSpaceForm(body).catch(() => ({
        ok: false as const,
        error: 'Operazione da confermare. Riconnettiti e riprova.',
      }))
      pending.current = false
      setResult(outcome)
      if (!outcome.ok) return
      ask(false)
      approve(false)
      if (reset) form.reset()
      onSuccess?.()
      if (outcome.href) {
        if (replace) router.replace(outcome.href)
        else router.push(outcome.href)
      }
    })
  }
  return (
    <form onSubmit={submit} className="min-w-0" aria-busy={busy} onChange={() => setResult(null)}>
      <fieldset disabled={busy} className={cn('min-w-0 disabled:opacity-70', className)}>
        {children}
        {confirm && asking && (
          <div className="basis-full rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <label className="flex items-start gap-2">
              <input className="mt-1 size-4 shrink-0" type="checkbox" required checked={approved} onChange={(e) => approve(e.target.checked)} />
              {confirm}
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="button small danger" disabled={!approved}>
                Conferma
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => {
                  ask(false)
                  approve(false)
                }}
              >
                Indietro
              </button>
            </div>
          </div>
        )}
      </fieldset>
      {busy && (
        <span role="status" className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <LoaderCircle aria-hidden size={14} className="animate-spin" />
          Un momento…
        </span>
      )}
      {!busy &&
        result &&
        (result.ok ? (
          result.notice && (
            <p role="status" className="mt-2 flex items-start gap-1.5 text-sm wrap-anywhere text-emerald-800">
              <Check aria-hidden className="mt-0.5 size-4 shrink-0" />
              {result.notice}
            </p>
          )
        ) : (
          <p role="alert" className="mt-2 flex items-start gap-1.5 text-sm wrap-anywhere text-destructive">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {result.error}
          </p>
        ))}
    </form>
  )
}

export function CopyLink({ url }: { url?: string }) {
  const [notice, setNotice] = useState('')
  async function copy() {
    const href = url ? new URL(url, window.location.origin).href : window.location.href
    try {
      await navigator.clipboard.writeText(href)
      setNotice('Copiato')
    } catch {
      setNotice(href)
    }
  }
  return (
    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
      <button className="button small" type="button" onClick={copy}>
        <Copy aria-hidden />
        Copia link
      </button>
      <span role="status" className="wrap-anywhere select-all">
        {notice}
      </span>
    </div>
  )
}

export function KeepCurrent({ path, id, revision }: { path: string; id?: string; revision?: string }) {
  const router = useRouter()
  const [refreshing, refresh] = useTransition()
  useEffect(() => {
    function update() {
      if (document.visibilityState !== 'visible') return
      if (id && revision) void seen(path, id, revision).catch(() => undefined)
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [path, id, revision])
  const update = useCallback(() => {
    if (document.visibilityState === 'visible' && !document.querySelector('form[aria-busy="true"]')) refresh(() => router.refresh())
  }, [router])
  const state = useBoardActivity(update, path)
  return (
    <>
      {state === 'offline' && (
        <span role="status" className="text-xs font-medium text-amber-900">
          Aggiornamenti in pausa
        </span>
      )}
      <button aria-label="Aggiorna attività" className="icon-btn" type="button" onClick={() => refresh(() => router.refresh())}>
        <RefreshCw className={refreshing ? 'animate-spin' : ''} />
      </button>
    </>
  )
}
