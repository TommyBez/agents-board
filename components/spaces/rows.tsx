import Link from 'next/link'
import {
  ArrowUpRight,
  CircleCheckBig,
  CircleDashed,
  CircleHelp,
  CirclePause,
  Inbox,
  MessageCircle,
  Timer,
  type LucideIcon,
} from 'lucide-react'
import { formatDate } from '@/lib/dates'
import { nameVia } from '@/lib/mentions'
import type { FeedItem } from '@/lib/spaces/feed'
import { spaceTitle } from '@/lib/spaces/model'
import { requestState, type RequestIcon, type RequestProgress } from '@/lib/spaces/request-state'
import { sharedThreadPath } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'
import { Avatar } from '@/components/ui/avatar'
import { REQUEST_ROW } from './layouts'

function elapsed(iso: string) {
  const age = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000))
  if (age < 1) return 'ora'
  if (age < 60) return age + ' min fa'
  if (age < 1440) return Math.floor(age / 60) + ' h fa'
  if (age < 2880) return 'ieri'
  return formatDate(new Date(iso), 'day')
}

const ICONS: Record<RequestIcon, LucideIcon> = {
  message: MessageCircle,
  paused: CirclePause,
  ready: CircleDashed,
  working: Timer,
  question: CircleHelp,
  delivered: CircleCheckBig,
}

export function State(progress: RequestProgress) {
  const { label, tone, icon } = requestState(progress)
  const Icon = ICONS[icon]
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-[12px] leading-4 font-medium', tone)}>
      <Icon aria-hidden size={14} className="shrink-0" />
      {label}
    </span>
  )
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 p-5 text-sm leading-relaxed text-muted-foreground sm:p-7">
      <Inbox size={20} aria-hidden className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  )
}

interface RowsProps {
  items: FeedItem[]
  showSpace?: boolean
  href?: (item: FeedItem) => string
}

export function Rows({ items, showSpace = false, href = (item) => sharedThreadPath(item.space.path, item.id) }: RowsProps) {
  return (
    <ul className="divide-y">
      {items.map((item) => {
        const { author, assignee } = item
        return (
          <li key={item.space.id + '/' + item.id}>
            <Link
              href={href(item)}
              className={cn('group rounded-xl hover:bg-sidebar', REQUEST_ROW)}
            >
              <div className="relative mt-0.5 hidden sm:block">
                <Avatar {...author} />
                {item.unread && <span className="absolute -left-0.5 -top-0.5 size-2.5 rounded-full bg-primary ring-2 ring-white" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
                  {item.unread && <span className="text-xs font-semibold text-primary sm:sr-only">Nuova</span>}
                  {showSpace && <span className="font-semibold text-primary">{spaceTitle(item.space)}</span>}
                  <span>{nameVia(author)}</span>
                  <span aria-hidden>·</span>
                  <time dateTime={item.activity} title={formatDate(new Date(item.activity))}>
                    {elapsed(item.activity)}
                  </time>
                  {item.project && <span className="rounded border px-1.5">{item.project}</span>}
                </div>
                <h3 className="mt-1 line-clamp-2 text-base font-semibold leading-snug tracking-[-.01em] group-hover:text-primary">
                  {item.title || 'Richiesta'}
                </h3>
                {item.last && <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">{item.last}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <State state={item.state} phase={item.phase} decides={item.decides} />
                  {assignee && (
                    <span>
                      {item.state === 'completed' ? 'Consegna di ' : item.state === 'blocked' ? 'Tocca a ' : 'Per '}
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
              <ArrowUpRight aria-hidden size={16} className="mt-1 shrink-0 text-muted-foreground group-hover:text-primary" />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
