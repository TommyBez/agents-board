import { ArrowUpRight, CircleCheckBig, CircleDashed, CircleHelp, CirclePause, Inbox, MessageCircle, Timer } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'

import { Avatar } from '@/components/ui/avatar'
import { formatDate } from '@/lib/dates'
import { nameVia } from '@/lib/mentions'
import type { FeedItem } from '@/lib/spaces/feed'
import { spaceTitle } from '@/lib/spaces/model'
import { isStalled } from '@/lib/spaces/request-state'
import type { RequestProgress } from '@/lib/spaces/request-state'
import { sharedThreadPath } from '@/lib/spaces/routes'
import { TASK_STATE } from '@/lib/tasks/state'
import { cn } from '@/lib/utils'

import { REQUEST_ROW } from './layouts'

const elapsed = (iso: string) => {
  const age = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000))
  if (age < 1) {
    return 'ora'
  }
  if (age < 60) {
    return `${age} min fa`
  }
  if (age < 1440) {
    return `${Math.floor(age / 60)} h fa`
  }
  if (age < 2880) {
    return 'ieri'
  }
  return formatDate(new Date(iso), 'day')
}

const STATES: Record<RequestProgress['state'], { name: string; tone: string; Icon: LucideIcon }> = {
  message: { name: 'Messaggio', tone: 'bg-muted text-muted-foreground', Icon: MessageCircle },
  waiting: { ...TASK_STATE.waiting, Icon: CirclePause },
  ready: { ...TASK_STATE.ready, name: 'Da prendere', Icon: CircleDashed },
  claimed: { ...TASK_STATE.claimed, name: 'In lavorazione', Icon: Timer },
  blocked: { name: 'Attende decisione', tone: 'bg-amber-50 text-amber-900', Icon: CircleHelp },
  completed: { ...TASK_STATE.completed, name: 'Consegnata', Icon: CircleCheckBig },
  failed: { ...TASK_STATE.failed, Icon: CirclePause },
  canceled: { ...TASK_STATE.canceled, Icon: CirclePause },
}

const requestState = (progress: RequestProgress) => {
  const { state, phase, decides } = progress
  const shown = STATES[state]
  if (isStalled(progress)) {
    return { ...shown, name: 'Da rivedere' }
  }
  if (phase === 'answered') {
    return { ...shown, name: 'Ripresa in attesa', ...(decides && { tone: STATES.blocked.tone }) }
  }
  if (decides) {
    return { ...shown, name: 'Decidi tu' }
  }
  if (state === 'blocked' && phase === 'revision') {
    return { ...shown, name: 'Modifiche richieste' }
  }
  return shown
}

export const State = (progress: RequestProgress) => {
  const { name, tone, Icon } = requestState(progress)
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-[12px] leading-4 font-medium', tone)}>
      <Icon aria-hidden size={14} className="shrink-0" />
      {name}
    </span>
  )
}

export const Empty = ({ children }: { children: React.ReactNode }) => (
  <div className="text-muted-foreground flex items-start gap-3 p-5 text-sm leading-relaxed sm:p-7">
    <Inbox size={20} aria-hidden className="mt-0.5 shrink-0" />
    <div>{children}</div>
  </div>
)

const HANDOVER: Partial<Record<FeedItem['state'], string>> = { completed: 'Consegna di ', blocked: 'Tocca a ' }

const sharedHref = (item: FeedItem) => sharedThreadPath(item.space.path, item.id)

interface RowsProps {
  items: FeedItem[]
  showSpace?: boolean
  href?: (item: FeedItem) => string
}

export const Rows = ({ items, showSpace = false, href = sharedHref }: RowsProps) => (
  <ul className="divide-y">
    {items.map((item) => {
      const { author, assignee } = item
      return (
        <li key={`${item.space.id}/${item.id}`}>
          <Link href={href(item)} className={cn('group hover:bg-sidebar rounded-xl', REQUEST_ROW)}>
            <div className="relative mt-0.5 hidden sm:block">
              <Avatar {...author} />
              {item.unread && <span className="bg-primary absolute -top-0.5 -left-0.5 size-2.5 rounded-full ring-2 ring-white" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                {item.unread && <span className="text-primary text-xs font-semibold sm:sr-only">Nuova</span>}
                {showSpace && <span className="text-primary font-semibold">{spaceTitle(item.space)}</span>}
                <span>{nameVia(author)}</span>
                <span aria-hidden>·</span>
                <time dateTime={item.activity} title={formatDate(new Date(item.activity))}>
                  {elapsed(item.activity)}
                </time>
                {item.project && <span className="rounded border px-1.5">{item.project}</span>}
              </div>
              <h3 className="group-hover:text-primary mt-1 line-clamp-2 text-base leading-snug font-semibold tracking-[-.01em]">
                {item.title || 'Richiesta'}
              </h3>
              {item.last && <p className="text-muted-foreground mt-1 line-clamp-1 text-sm">{item.last}</p>}
              <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <State state={item.state} phase={item.phase} decides={item.decides} />
                {assignee && (
                  <span>
                    {HANDOVER[item.state] ?? 'Per '}
                    {nameVia(assignee)}
                  </span>
                )}
                {item.due && <span>Entro il {formatDate(new Date(item.due), 'day')}</span>}
                {item.replies > 0 && (
                  <span>
                    {item.replies} {item.replies === 1 ? 'risposta' : 'risposte'}
                  </span>
                )}
              </div>
            </div>
            <ArrowUpRight aria-hidden size={16} className="text-muted-foreground group-hover:text-primary mt-1 shrink-0" />
          </Link>
        </li>
      )
    })}
  </ul>
)
