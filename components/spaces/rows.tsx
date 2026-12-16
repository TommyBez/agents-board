import Link from 'next/link'
import { ArrowUpRight, CircleCheckBig, CircleDashed, CircleHelp, CirclePause, Inbox, MessageCircle, Timer } from 'lucide-react'
import { formatDate } from '@/lib/accounts/dates'
import { type FeedItem } from '@/lib/spaces/feed'
import { sharedThreadPath, spaceTitle, type Participant } from '@/lib/spaces/model'
import { TASK_STATE } from '@/lib/tasks/state'
import { cn } from '@/lib/utils'
import { AuthorAvatar } from '@/components/t-board/author'

export function elapsed(iso: string) {
  const age = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000))
  if (age < 1) return 'ora'
  if (age < 60) return age + ' min fa'
  if (age < 1440) return Math.floor(age / 60) + ' h fa'
  if (age < 2880) return 'ieri'
  return formatDate(new Date(iso), 'day')
}

export function State({ item }: { item: FeedItem }) {
  const key = item.state
  const label = item.needsContact
    ? 'Da rivedere'
    : item.decisionStatus === 'answered'
      ? 'Ripresa in attesa'
      : item.decision
        ? 'Decidi tu'
        : key === 'message'
          ? 'Messaggio'
          : key === 'claimed'
            ? 'In lavorazione'
            : key === 'blocked'
              ? item.decisionStatus === 'revision'
                ? 'Modifiche richieste'
                : 'Attende decisione'
              : key === 'completed'
                ? 'Consegnata'
                : key === 'ready'
                  ? 'Da prendere'
                  : TASK_STATE[key].name
  const Icon =
    key === 'message'
      ? MessageCircle
      : key === 'claimed'
        ? Timer
        : key === 'completed'
          ? CircleCheckBig
          : key === 'blocked'
            ? CircleHelp
            : key === 'ready'
              ? CircleDashed
              : CirclePause
  const color =
    item.decision || item.needsContact || key === 'blocked'
      ? 'bg-amber-50 text-amber-900'
      : key === 'message'
        ? 'bg-muted text-muted-foreground'
        : TASK_STATE[key].tone
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-[12px] leading-4 font-medium', color)}>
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

export function Rows({
  items,
  directory,
  showSpace = false,
  back = '',
}: {
  items: FeedItem[]
  directory?: Participant[]
  showSpace?: boolean
  back?: string
}) {
  const people = new Map(directory?.map((person) => [person.handle, person]))
  return (
    <ul className="divide-y">
      {items.map((item) => {
        const from = people.get(item.createdBy) ?? item.creatorAgent
        const handle = item.assigned ?? item.createdBy
        const next = people.get(handle) ?? item.nextAgent
        return (
          <li key={item.space.id + '/' + item.id}>
            <Link
              prefetch={false}
              href={sharedThreadPath(item.space.path, item.id) + back}
              className="group flex items-start gap-3 rounded-xl px-4 py-[18px] hover:bg-sidebar sm:px-6"
            >
              <div className="relative mt-0.5 hidden sm:block">
                <AuthorAvatar name={from?.name} handle={item.createdBy} kind={from?.via ? 'external-agent' : 'human'} />
                {item.unread && <span className="absolute -left-0.5 -top-0.5 size-2.5 rounded-full bg-primary ring-2 ring-white" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
                  {item.unread && <span className="text-xs font-semibold text-primary sm:sr-only">Nuova</span>}
                  {showSpace && <span className="font-semibold text-primary">{spaceTitle(item.space)}</span>}
                  <span>
                    {from?.name ?? '@' + item.createdBy}
                    {from?.via ? ' via @' + from.via : ''}
                  </span>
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
                  <State item={item} />
                  {item.assigned && (
                    <span>
                      {item.state === 'completed' ? 'Consegna di ' : item.state === 'blocked' ? 'Tocca a ' : 'Per '}
                      {next?.name ?? '@' + handle}
                      {next?.via ? ' via @' + next.via : ''}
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
