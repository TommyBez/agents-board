'use client'

import { toast } from '@ui-sdk/react/toast'
import {
  AlarmClock,
  Archive,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CheckCheck,
  ChevronRight,
  CircleCheckBig,
  Clock,
  Folder,
  MailOpen,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'

import { SpaceAvatar } from '@/components/spaces/space-avatar'
import { attempt } from '@/components/ui/action-form'
import { Avatar } from '@/components/ui/avatar'
import { Panel } from '@/components/ui/panel'
import { markAllInboxRead, updateInbox } from '@/lib/inbox/actions'
import type { InboxChange } from '@/lib/inbox/model'
import { nameVia } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { spaceTitle } from '@/lib/spaces/model'
import type { SpaceOption } from '@/lib/spaces/model'
import type { MessageRow, Overview, TaskRow } from '@/lib/spaces/overview'
import { defaultTriageTab, triageOverview } from '@/lib/spaces/overview-triage'
import type { DeduplicatedOverview, TriageTab } from '@/lib/spaces/overview-triage'
import { spaceEntry } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

import { useDates } from './dates'
import { Empty } from './empty'
import { tomorrow } from './format'
import { TaskMeta, TaskPerson } from './task-card'
import { TaskStateBadge } from './task-state-badge'
import { Options } from './ui'

const GROUP_LIMIT = 20
const REFRESH_AFTER_MS = 15_000

const REASONS = [
  ['mention', 'Menzione'],
  ['added', 'Salvato'],
  ['task', 'Task'],
  ['thread', 'Risposta'],
  ['channel', 'Canale seguito'],
] as const

const UNREAD_TASKS = { ready: 'Pronto per te', assigned: 'Assegnato a te' }

const TAB_LABELS: Record<TriageTab, string> = {
  waiting: 'Attenzione',
  assigned: 'Assegnati',
  unread: 'Da leggere',
  follow: 'Da seguire',
  completed: 'Completati',
}

const reasonLabel = ({ unreadTask, reasons }: Pick<MessageRow, 'unreadTask' | 'reasons'>) =>
  unreadTask ? UNREAD_TASKS[unreadTask] : REASONS.find(([key]) => reasons.includes(key))?.[1]

const attentionAction = ({ task }: TaskRow): { label: string; tone: string } | null => {
  if (task.stop?.kind === 'decision' && task.waitsForYou) {
    return { label: 'Decidi', tone: 'border-[#f0cf80] bg-[#fff8e6] text-[#8d5705]' }
  }
  if (task.stop?.kind === 'question' && task.waitsForYou) {
    return { label: 'Rispondi', tone: 'border-[#f0cf80] bg-[#fff8e6] text-[#8d5705]' }
  }
  if (task.state === 'failed') {
    return { label: 'Riprova', tone: 'border-[#f2bfba] bg-[#fff5f4] text-[#ae3732]' }
  }
  return null
}

const accentFor = ({ task }: TaskRow, emphasize: boolean) => {
  if (!emphasize) {
    return ''
  }
  if (task.state === 'failed' || task.stop?.kind === 'proposal' || task.stop?.kind === 'edited') {
    return 'shadow-[inset_3px_0_0_#bb3543]'
  }
  return 'shadow-[inset_3px_0_0_#d97706]'
}

const expandLabel = (isExpanded: boolean, hiddenCount: number) => {
  if (isExpanded) {
    return 'Mostra meno'
  }
  return hiddenCount === 1 ? 'Mostra un altro' : `Mostra altri ${hiddenCount}`
}

const emptyDetail = (activeSpace: SpaceOption | null, activeTab: TriageTab, totalItems: number, moreUnread: boolean): string | null => {
  if (activeTab === 'unread' && moreUnread) {
    return activeSpace === null
      ? 'Nessun altro messaggio in questa pagina: puoi caricare i messaggi precedenti.'
      : `Nessun messaggio in questa pagina per ${spaceTitle(activeSpace)}: puoi caricare i messaggi precedenti.`
  }
  if (activeSpace !== null) {
    return `Nessuna attività in ${TAB_LABELS[activeTab].toLowerCase()} per ${spaceTitle(activeSpace)}.`
  }
  if (totalItems === 0) {
    return 'Quando arrivano decisioni, domande, task assegnati o menzioni li trovi qui.'
  }
  return null
}

const summaryText = (view: DeduplicatedOverview) => {
  const parts: string[] = []
  if (view.waiting.length > 0) {
    parts.push(view.waiting.length === 1 ? '1 richiede attenzione' : `${view.waiting.length} richiedono attenzione`)
  }
  if (view.assigned.length > 0) {
    parts.push(view.assigned.length === 1 ? '1 assegnato' : `${view.assigned.length} assegnati`)
  }
  if (view.unread.length > 0) {
    parts.push(view.unread.length === 1 ? '1 da leggere' : `${view.unread.length} da leggere`)
  }
  return parts.length > 0 ? parts.join(' · ') : 'Tutto in pari.'
}

const SpacePlace = ({ space, channel, unread = false }: { space: SpaceOption; channel: string; unread?: boolean }) => (
  <span className="text-muted-foreground inline-flex min-w-0 items-center gap-1.5 text-[12px]">
    <SpaceAvatar space={space} size="xs" />
    <span className="text-foreground truncate font-semibold">{spaceTitle(space)}</span>
    <span aria-hidden>·</span>
    <span className="truncate">#{channel}</span>
    {unread && (
      <span className="bg-primary size-1.5 shrink-0 rounded-full" title="Contiene messaggi non letti">
        <span className="sr-only">Non letto</span>
      </span>
    )}
  </span>
)

const HomeTaskRow = ({ row, unread, emphasize }: { row: TaskRow; unread: boolean; emphasize: boolean }) => {
  const { space, task, title, href } = row
  const question = task.stop?.kind === 'edited' ? null : task.blocked?.reason
  const excerpt = question ?? task.reason ?? task.result
  const cta = emphasize ? attentionAction(row) : null
  return (
    <li>
      <Link href={href} className={cn('group hover:bg-muted/65 flex items-center gap-3 px-4 py-3.5 sm:px-5', accentFor(row, emphasize))}>
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <SpacePlace space={space} channel={task.channel} unread={unread} />
          <span className="group-hover:text-primary line-clamp-2 text-[14.5px] leading-snug font-semibold wrap-anywhere">
            {snippet(title)}
          </span>
          {excerpt !== null && (
            <span
              className={cn(
                'line-clamp-2 rounded-lg px-2.5 py-1.5 text-[13px] leading-snug wrap-anywhere',
                task.state === 'failed' ? 'text-destructive bg-[#ffebe9]/55' : 'bg-muted/80 text-secondary-foreground'
              )}
            >
              {snippet(excerpt)}
            </span>
          )}
          <span className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
            <TaskStateBadge {...task} />
            <TaskPerson task={task} />
            <TaskMeta task={task} />
            {task.project && (
              <span className="text-primary inline-flex max-w-[16rem] items-center gap-1 truncate font-medium">
                <Folder size={12} className="shrink-0" aria-hidden />
                <span className="truncate">{task.project}</span>
              </span>
            )}
          </span>
        </span>
        {cta ? (
          <span className={cn('hidden shrink-0 rounded-md border px-2.5 py-1 text-xs font-semibold sm:inline-flex', cta.tone)}>
            {cta.label}
          </span>
        ) : (
          <ChevronRight
            size={16}
            aria-hidden
            className="text-muted-foreground group-hover:text-primary shrink-0 transition-transform group-hover:translate-x-0.5"
          />
        )}
      </Link>
    </li>
  )
}

interface HomeMessageRowProps {
  row: MessageRow
  onDismiss: (id: string, version: number) => void
  onRestore: (id: string) => void
}

const HomeMessageRow = ({ row, onDismiss, onRestore }: HomeMessageRowProps) => {
  const [pending, start] = useTransition()
  const { fullDate, shortDate } = useDates()
  const kind = reasonLabel(row)

  const runChange = (input: InboxChange, label: string, undo: InboxChange) => {
    onDismiss(row.id, row.version)
    start(async () => {
      const result = await attempt(async () => await updateInbox({ space: row.space.path, ...input }))
      if (!result.ok) {
        onRestore(row.id)
        toast(result.error)
        return
      }
      toast(label, {
        action: {
          label: 'Annulla',
          onAction: async () => {
            onRestore(row.id)
            const outcome = await attempt(async () => await updateInbox({ space: row.space.path, ...undo }))
            if (!outcome.ok) {
              onDismiss(row.id, row.version)
              toast(outcome.error)
            }
          },
        },
      })
    })
  }

  const snooze = (date: Date) => {
    runChange({ action: 'snooze', id: row.id, until: date.toISOString() }, 'Conversazione posticipata', { action: 'unsnooze', id: row.id })
  }

  return (
    <li className="group hover:bg-muted/65 flex flex-wrap items-center gap-x-3 px-4 py-3.5 sm:flex-nowrap sm:px-5">
      <Link href={row.href} className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <SpacePlace space={row.space} channel={row.channel} />
          {kind !== undefined && <span className="bg-accent text-primary rounded px-1.5 py-0.5 text-[11px] font-medium">{kind}</span>}
          <time className="text-muted-foreground ml-auto text-xs" dateTime={row.at} title={fullDate(row.at)}>
            {shortDate(row.at)}
          </time>
        </span>
        <span className="group-hover:text-primary line-clamp-2 text-[14.5px] leading-snug font-semibold wrap-anywhere">
          {snippet(row.text) || 'Messaggio rimosso'}
        </span>
        <span className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Avatar {...row.author} size="xs" />
            <span className="truncate">{nameVia(row.author)}</span>
          </span>
          {row.context !== null && <span className="min-w-0 truncate">· {row.context}</span>}
        </span>
      </Link>
      <div className="ml-auto flex basis-full justify-end gap-0.5 pt-1 sm:basis-auto sm:pt-0 sm:pl-2">
        <button
          type="button"
          className="icon-btn"
          disabled={pending}
          title="Segna come letto"
          aria-label="Segna come letto"
          onClick={() => {
            runChange({ action: 'read', id: row.id }, 'Segnato come letto', { action: 'unread', id: row.id })
          }}
        >
          <MailOpen />
        </button>
        <Options
          disabled={pending}
          title="Posticipa"
          items={[
            {
              title: 'Tra un’ora',
              icon: Clock,
              handleSelect: () => {
                snooze(new Date(Date.now() + 3_600_000))
              },
            },
            {
              title: 'Domani alle 9',
              icon: CalendarDays,
              handleSelect: () => {
                snooze(tomorrow())
              },
            },
            {
              title: 'Tra una settimana',
              icon: CalendarClock,
              handleSelect: () => {
                snooze(new Date(Date.now() + 7 * 86_400_000))
              },
            },
          ]}
        >
          <AlarmClock />
        </Options>
        <button
          type="button"
          className="icon-btn"
          disabled={pending}
          title="Rimuovi dalla posta"
          aria-label="Rimuovi dalla posta"
          onClick={() => {
            runChange({ action: 'remove', id: row.id }, 'Rimosso dalla posta', { action: 'add', id: row.id })
          }}
        >
          <Archive />
        </button>
      </div>
    </li>
  )
}

interface SpaceFilterBarProps {
  spaces: SpaceOption[]
  data: Overview
  dismissed: ReadonlyMap<string, number>
  selectedSpace: string | null
  onSelect: (space: string | null) => void
}

const SpaceFilterBar = ({ spaces, data, dismissed, selectedSpace, onSelect }: SpaceFilterBarProps) => (
  <fieldset className="flex flex-wrap items-center gap-1.5 border-0 p-0" aria-label="Filtra per spazio">
    <button
      type="button"
      className={cn(
        'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium',
        selectedSpace === null
          ? 'border-primary/35 bg-accent text-primary'
          : 'border-border text-muted-foreground hover:text-foreground bg-white'
      )}
      aria-pressed={selectedSpace === null}
      onClick={() => {
        onSelect(null)
      }}
    >
      Tutti gli spazi
    </button>
    {spaces.map((space) => {
      const active = selectedSpace === space.path
      const spaceView = triageOverview(data, space.path, dismissed)
      const hasWaiting = spaceView.waiting.length > 0
      const hasUnread = spaceView.unread.length > 0
      return (
        <button
          key={space.id}
          type="button"
          className={cn(
            'inline-flex min-h-8 items-center gap-1.5 rounded-full border py-0.5 pr-3 pl-1.5 text-[13px] font-medium',
            active ? 'border-primary/35 bg-accent text-primary' : 'border-border text-muted-foreground hover:text-foreground bg-white'
          )}
          aria-pressed={active}
          onClick={() => {
            onSelect(active ? null : space.path)
          }}
        >
          <SpaceAvatar space={space} size="xs" />
          <span className="max-w-[11rem] truncate">{spaceTitle(space)}</span>
          {hasWaiting ? (
            <span className="size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
          ) : (
            hasUnread && <span className="bg-primary size-1.5 shrink-0 rounded-full" aria-hidden />
          )}
        </button>
      )
    })}
  </fieldset>
)

interface TriageTabsProps {
  tabs: TriageTab[]
  activeTab: TriageTab
  view: DeduplicatedOverview
  markingAll: boolean
  onSelect: (tab: TriageTab) => void
  onMarkAllRead: () => void
}

const TriageTabs = ({ tabs, activeTab, view, markingAll, onSelect, onMarkAllRead }: TriageTabsProps) => (
  <div className="flex flex-wrap items-center justify-between gap-2">
    <div className="bg-muted inline-flex max-w-full flex-wrap gap-0.5 rounded-lg p-1" role="tablist" aria-label="Attività">
      {tabs.map((tab) => {
        const count = view[tab].length
        const selected = activeTab === tab
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={selected}
            className="filter-btn aria-selected:bg-card aria-selected:text-foreground aria-selected:shadow-[0_1px_4px_#141c421a,0_0_0_1px_#141c420a]"
            onClick={() => {
              onSelect(tab)
            }}
          >
            <span>{TAB_LABELS[tab]}</span>
            <span
              className={cn(
                'rounded-full px-1.5 text-[11px] leading-4 font-semibold tabular-nums',
                selected ? 'bg-accent text-primary' : 'bg-secondary text-muted-foreground'
              )}
            >
              {count}
            </span>
          </button>
        )
      })}
    </div>

    {activeTab === 'unread' && view.unread.length > 0 && (
      <button type="button" className="button small" disabled={markingAll} onClick={onMarkAllRead}>
        <CheckCheck aria-hidden />
        Segna tutto come letto
      </button>
    )}
  </div>
)

interface TriageBodyProps {
  activeTab: TriageTab
  view: DeduplicatedOverview
  activeSpace: SpaceOption | null
  totalItems: number
  isExpanded: boolean
  moreUnread: boolean
  depth: number
  onToggleExpand: () => void
  onDismiss: (id: string, version: number) => void
  onRestore: (id: string) => void
}

const TriageBody = ({
  activeTab,
  view,
  activeSpace,
  totalItems,
  isExpanded,
  moreUnread,
  depth,
  onToggleExpand,
  onDismiss,
  onRestore,
}: TriageBodyProps) => {
  const currentCount = view[activeTab].length
  if (currentCount === 0) {
    const detail = emptyDetail(activeSpace, activeTab, totalItems, moreUnread)
    return (
      <Panel className="px-4 py-8 text-center">
        <Empty icon={CircleCheckBig} title={totalItems === 0 ? 'Tutto in pari' : 'Nessun elemento in questa scheda'} />
        {detail !== null && <p className="text-muted-foreground mx-auto max-w-sm text-sm">{detail}</p>}
        {activeTab === 'unread' && moreUnread && (
          <div className="mt-4 flex justify-center">
            <Link scroll={false} prefetch={false} className="button small" href={`/spazi?letture=${depth + 1}`}>
              Carica altri messaggi
            </Link>
          </div>
        )}
      </Panel>
    )
  }

  const hiddenCount = Math.max(0, currentCount - GROUP_LIMIT)
  const limit = isExpanded ? currentCount : GROUP_LIMIT
  const showLoadMore = activeTab === 'unread' && moreUnread && (hiddenCount === 0 || isExpanded)

  return (
    <Panel aria-label={TAB_LABELS[activeTab]} className="overflow-hidden">
      <ul className="divide-y">
        {activeTab === 'unread'
          ? view.unread.slice(0, limit).map((row) => <HomeMessageRow key={row.id} row={row} onDismiss={onDismiss} onRestore={onRestore} />)
          : view[activeTab]
              .slice(0, limit)
              .map((row) => (
                <HomeTaskRow key={row.task.id} row={row} unread={view.mergedThreads.has(row.task.id)} emphasize={activeTab === 'waiting'} />
              ))}
      </ul>
      {(hiddenCount > 0 || showLoadMore) && (
        <div className="flex flex-wrap items-center gap-3 border-t px-4 py-3 sm:px-5">
          {hiddenCount > 0 && (
            <button type="button" className="text-primary text-sm font-medium hover:underline" onClick={onToggleExpand}>
              {expandLabel(isExpanded, hiddenCount)}
            </button>
          )}
          {showLoadMore && (
            <Link scroll={false} prefetch={false} className="button small" href={`/spazi?letture=${depth + 1}`}>
              Carica altri messaggi
            </Link>
          )}
        </div>
      )}
    </Panel>
  )
}

interface HomeTriageProps {
  spaces: SpaceOption[]
  data: Overview
  depth: number
}

export const HomeTriage = ({ spaces, data, depth }: HomeTriageProps) => {
  const router = useRouter()
  const lastRefresh = useRef(0)
  const [selectedSpace, setSelectedSpace] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<ReadonlyMap<string, number>>(() => new Map())
  const [expanded, setExpanded] = useState<Partial<Record<TriageTab, boolean>>>({})
  const [preferredTab, setPreferredTab] = useState<TriageTab | null>(null)
  const [markingAll, startMarkAll] = useTransition()

  useEffect(() => {
    lastRefresh.current = Date.now()
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRefresh.current >= REFRESH_AFTER_MS) {
        lastRefresh.current = Date.now()
        router.refresh()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [router])

  const allView = triageOverview(data, null, dismissed)
  const view = selectedSpace === null ? allView : triageOverview(data, selectedSpace, dismissed)
  const availableTabs: TriageTab[] = [
    'waiting',
    'assigned',
    'unread',
    ...(allView.follow.length > 0 ? (['follow'] as const) : []),
    ...(allView.completed.length > 0 ? (['completed'] as const) : []),
  ]
  const activeTab = preferredTab !== null && availableTabs.includes(preferredTab) ? preferredTab : defaultTriageTab(view)

  const activeSpace = selectedSpace === null ? null : (spaces.find((space) => space.path === selectedSpace) ?? null)

  const dismiss = (id: string, version: number) => {
    setDismissed((current) => new Map([...current, [id, version]]))
  }

  const restore = (id: string) => {
    setDismissed((current) => {
      const next = new Map(current)
      next.delete(id)
      return next
    })
  }

  const markVisibleRead = () => {
    const rows = view.unread
    const targetSpaces = [...new Set(rows.map((row) => row.space.path))]
    if (!targetSpaces.length) {
      return
    }
    setDismissed((current) => {
      const next = new Map(current)
      for (const row of rows) {
        next.set(row.id, row.version)
      }
      return next
    })
    startMarkAll(async () => {
      const results = await Promise.all(targetSpaces.map(async (space) => await attempt(async () => await markAllInboxRead({ space }))))
      const failed = results.find((result) => !result.ok)
      if (failed && !failed.ok) {
        setDismissed((current) => {
          const next = new Map(current)
          for (const row of rows) {
            if (next.get(row.id) === row.version) {
              next.delete(row.id)
            }
          }
          return next
        })
        toast(failed.error)
      }
    })
  }

  const totalItems =
    allView.waiting.length + allView.assigned.length + allView.unread.length + allView.follow.length + allView.completed.length

  const isExpanded = (expanded[activeTab] ?? false) || (activeTab === 'unread' && depth > 1)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground text-sm">{summaryText(view)}</p>
        {activeSpace !== null && (
          <Link href={spaceEntry(activeSpace)} className="button small primary">
            Entra in {spaceTitle(activeSpace)}
            <ArrowRight aria-hidden />
          </Link>
        )}
      </div>

      {spaces.length > 1 && (
        <SpaceFilterBar spaces={spaces} data={data} dismissed={dismissed} selectedSpace={selectedSpace} onSelect={setSelectedSpace} />
      )}

      <TriageTabs
        tabs={availableTabs}
        activeTab={activeTab}
        view={view}
        markingAll={markingAll}
        onSelect={setPreferredTab}
        onMarkAllRead={markVisibleRead}
      />

      {activeTab === 'unread' && view.mergedCount > 0 && (
        <p className="text-muted-foreground bg-muted/70 rounded-xl border px-3.5 py-2 text-[13px]">
          {view.mergedCount === 1
            ? '1 notifica è già inclusa nei task sopra per evitare duplicati.'
            : `${view.mergedCount} notifiche sono già incluse nei task sopra per evitare duplicati.`}
        </p>
      )}

      <TriageBody
        activeTab={activeTab}
        view={view}
        activeSpace={activeSpace}
        totalItems={totalItems}
        isExpanded={isExpanded}
        moreUnread={data.unread.more}
        depth={depth}
        onToggleExpand={() => {
          setExpanded((current) => ({ ...current, [activeTab]: !isExpanded }))
        }}
        onDismiss={dismiss}
        onRestore={restore}
      />
    </div>
  )
}
