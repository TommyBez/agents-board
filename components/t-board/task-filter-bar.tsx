import { Bot, CalendarDays, Columns3, Flag, List, Search, SlidersHorizontal, UserRound, X } from 'lucide-react'
import { Suspense, use } from 'react'

import { Avatar } from '@/components/ui/avatar'
import { nameVia } from '@/lib/mentions'
import { activeSecondaryFilters, MY_AGENTS, NO_PROJECT, UNASSIGNED } from '@/lib/tasks/filters'
import type { ActiveDueFilter, ContextualFilterOptions, SecondaryFilterKey, StatusFilter, TaskFilters } from '@/lib/tasks/filters'
import { TASK_STATE } from '@/lib/tasks/state'
import type { ChatAuthor, Directory } from '@/lib/types'
import { cn } from '@/lib/utils'

import { ChannelSelect } from './channel-select'
import { Choice } from './choice'
import type { ChoiceItem } from './choice'
import { PRIORITY_NAMES, PRIORITY_TONES } from './task-labels'

export type TaskLayout = 'list' | 'kanban'

export const STATUS_LABELS: Record<StatusFilter, string> = {
  all: 'Tutti',
  open: 'Aperti',
  ready: TASK_STATE.ready.plural,
  claimed: TASK_STATE.claimed.plural,
  waiting: TASK_STATE.waiting.plural,
  blocked: TASK_STATE.blocked.plural,
  decision: 'Da decidere',
  failed: TASK_STATE.failed.plural,
  done: 'Chiusi',
}

const DUE_LABELS: Record<ActiveDueFilter, string> = {
  overdue: 'In ritardo',
  today: 'Oggi',
  week: 'Entro 7 giorni',
  scheduled: 'Con scadenza',
  none: 'Senza scadenza',
}

interface ActiveChip {
  key: SecondaryFilterKey
  label: string
  value: string
  clear: Partial<TaskFilters>
}

const personName = (value: string, viewer: string, people: readonly ChatAuthor[]) => {
  if (value === viewer) {
    return 'Assegnati a me'
  }
  if (value === MY_AGENTS) {
    return 'I miei agenti'
  }
  if (value === UNASSIGNED) {
    return 'Da assegnare'
  }
  const actor = people.find((item) => item.handle === value)
  return actor ? nameVia(actor) : `@${value}`
}

const activeChipsOf = (filters: TaskFilters, options: ContextualFilterOptions, viewer: string): ActiveChip[] =>
  activeSecondaryFilters(filters).map((key) => {
    if (key === 'person') {
      return {
        key,
        label: 'Responsabile',
        value: personName(filters.person, viewer, options.people.others),
        clear: { person: '' },
      }
    }
    if (key === 'priority') {
      return {
        key,
        label: 'Priorità',
        value: filters.priority ? PRIORITY_NAMES[filters.priority] : '',
        clear: { priority: '' },
      }
    }
    if (key === 'due') {
      return {
        key,
        label: 'Scadenza',
        value: filters.due ? DUE_LABELS[filters.due] : '',
        clear: { due: '' },
      }
    }
    if (key === 'channel') {
      return {
        key,
        label: 'Canale',
        value: `#${filters.channel}`,
        clear: { channel: '' },
      }
    }
    return {
      key,
      label: 'Progetto',
      value: filters.project === NO_PROJECT ? 'Senza progetto' : filters.project,
      clear: { project: '' },
    }
  })

interface MoreFiltersProps {
  filters: TaskFilters
  options: ContextualFilterOptions
  viewer: string
  directory: Promise<Directory>
  onChange: (patch: Partial<TaskFilters>) => void
}

interface TaskFilterBarProps extends MoreFiltersProps {
  onReset?: () => void
  statusItems: { value: StatusFilter; label: string }[]
  expanded: boolean
  onToggle: () => void
  layout: TaskLayout
  onLayout: (layout: TaskLayout) => void
}

export const TaskFilterBar = ({ statusItems, onReset, expanded, onToggle, layout, onLayout, ...more }: TaskFilterBarProps) => {
  const { filters, options, viewer, onChange } = more
  const activeChips = activeChipsOf(filters, options, viewer)
  const activeCount = activeChips.length
  const showExpanded = expanded && options.hasMore
  const showChips = !showExpanded && activeCount > 0
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 @xl:flex">
        <label
          className={cn(
            'col-span-3 flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border px-2.5 @xl:h-9',
            'focus-within:border-primary @2xl:max-w-[290px]'
          )}
        >
          <Search size={15} className="text-muted-foreground shrink-0" />
          <input
            className="min-w-0 flex-1 text-[13px] outline-none focus-visible:outline-none"
            type="search"
            aria-label="Filtra task"
            placeholder="Filtra task…"
            value={filters.query}
            onChange={(e) => {
              onChange({ query: e.target.value })
            }}
          />
        </label>
        <Choice
          label="Stato"
          value={filters.status}
          onChange={(status) => {
            onChange({ status })
          }}
          compact
          className="@xl:w-[165px]"
          items={statusItems}
        />
        {options.hasMore && (
          <button
            type="button"
            className={cn('button h-full gap-1.5 px-3', (showExpanded || activeCount > 0) && 'border-primary/25 bg-accent text-primary')}
            aria-pressed={showExpanded}
            aria-label="Altri filtri"
            title="Altri filtri"
            onClick={onToggle}
          >
            <SlidersHorizontal />
            {activeCount > 0 && (
              <span aria-hidden className="bg-primary/15 text-primary rounded-full px-1.5 text-[11px] leading-4 font-semibold tabular-nums">
                {activeCount}
              </span>
            )}
          </button>
        )}
        <div className="bg-muted ml-auto flex h-full rounded-lg p-0.5">
          <button
            type="button"
            className="filter-btn"
            title="Elenco"
            aria-label="Elenco"
            aria-pressed={layout === 'list'}
            onClick={() => {
              onLayout('list')
            }}
          >
            <List />
          </button>
          <button
            type="button"
            className="filter-btn"
            title="Kanban"
            aria-label="Kanban"
            aria-pressed={layout === 'kanban'}
            onClick={() => {
              onLayout('kanban')
            }}
          >
            <Columns3 />
          </button>
        </div>
      </div>
      {(showExpanded || showChips || Boolean(onReset)) && (
        <div className="flex flex-wrap items-center gap-2">
          {showExpanded && <MoreFilters {...more} />}
          {showChips &&
            activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => {
                  onChange(chip.clear)
                }}
                aria-label={`Rimuovi filtro ${chip.label}: ${chip.value}`}
                className="border-primary/20 bg-accent/70 text-primary hover:bg-accent inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium pointer-coarse:min-h-9"
              >
                <span className="text-primary/75 font-normal">{chip.label}:</span>
                <span className="max-w-44 truncate">{chip.value}</span>
                <X size={13} className="shrink-0" aria-hidden />
              </button>
            ))}
          {onReset && (
            <button type="button" onClick={onReset} className="filter-btn ml-auto" aria-label="Azzera filtri">
              <X />
              Azzera filtri
            </button>
          )}
        </div>
      )}
    </div>
  )
}

const MoreFilters = ({ filters, options, viewer, directory, onChange }: MoreFiltersProps) => (
  <>
    {options.people.visible && (
      <PersonFilter
        value={filters.person}
        viewer={viewer}
        options={options.people}
        onChange={(person) => {
          onChange({ person })
        }}
      />
    )}
    {options.showPriority && (
      <Choice
        compact
        className="min-w-36 flex-1 @2xl:max-w-[200px]"
        label="Filtra per priorità"
        value={filters.priority}
        onChange={(priority) => {
          onChange({ priority })
        }}
        items={[
          { value: '', label: 'Tutte le priorità' },
          ...options.priorities.map((priority) => ({
            value: priority,
            label: PRIORITY_NAMES[priority],
            icon: <Flag size={14} className={cn('shrink-0', PRIORITY_TONES[priority])} fill="currentColor" />,
          })),
        ]}
      />
    )}
    {options.showDue && (
      <Choice
        compact
        className="min-w-40 flex-1 @2xl:max-w-[210px]"
        label="Filtra per scadenza"
        value={filters.due}
        onChange={(due) => {
          onChange({ due })
        }}
        items={[
          { value: '', label: 'Tutte le scadenze' },
          ...options.dues.map((due) => ({
            value: due,
            label: DUE_LABELS[due],
            icon: due === 'overdue' ? <CalendarDays size={14} className="text-destructive shrink-0" /> : undefined,
          })),
        ]}
      />
    )}
    {options.showChannel && (
      <ContextualChannelFilter
        directory={directory}
        channels={options.channels}
        value={filters.channel}
        onChange={(channel) => {
          onChange({ channel })
        }}
      />
    )}
    {options.projects.visible && (
      <Choice
        compact
        className="min-w-40 flex-1 @2xl:max-w-[230px]"
        label="Filtra per progetto"
        value={filters.project}
        onChange={(project) => {
          onChange({ project })
        }}
        items={[
          { value: '', label: 'Tutti i progetti' },
          ...(options.projects.hasNone ? [{ value: NO_PROJECT, label: 'Senza progetto' }] : []),
          ...options.projects.names.map((name) => ({ value: name, label: name })),
        ]}
      />
    )}
  </>
)

interface ContextualChannelFilterProps {
  directory: Promise<Directory>
  channels: string[]
  value: string
  onChange: (value: string) => void
}

const ContextualChannelFilter = ({ directory, channels, value, onChange }: ContextualChannelFilterProps) => {
  const plain = channels.map((name) => ({ name, isPrivate: false, audience: '' }))
  return (
    <Suspense
      fallback={
        <ChannelSelect
          channels={plain}
          compact
          className="min-w-40 flex-1 @2xl:max-w-[220px]"
          label="Filtra per canale"
          all="Tutti i canali"
          value={value}
          onChange={onChange}
        />
      }
    >
      <ResolvedChannelFilter directory={directory} channels={channels} value={value} onChange={onChange} />
    </Suspense>
  )
}

const ResolvedChannelFilter = ({ directory, channels, value, onChange }: ContextualChannelFilterProps) => {
  const privateNames = new Set(
    use(directory)
      .channels.filter((item) => item.isPrivate)
      .map((item) => item.name)
  )
  return (
    <ChannelSelect
      channels={channels.map((name) => ({ name, isPrivate: privateNames.has(name), audience: '' }))}
      compact
      className="min-w-40 flex-1 @2xl:max-w-[220px]"
      label="Filtra per canale"
      all="Tutti i canali"
      value={value}
      onChange={onChange}
    />
  )
}

interface PersonFilterProps {
  value: string
  viewer: string
  options: ContextualFilterOptions['people']
  onChange: (value: string) => void
}

const PersonFilter = ({ value, viewer, options, onChange }: PersonFilterProps) => {
  const items: ChoiceItem[] = [{ value: '', label: 'Tutti i responsabili' }]
  if (options.hasMe) {
    items.push({
      value: viewer,
      label: 'Assegnati a me',
      icon: options.me ? <Avatar {...options.me} size="xs" /> : <UserRound size={14} className="text-muted-foreground shrink-0" />,
    })
  }
  if (options.hasMyAgents) {
    items.push({
      value: MY_AGENTS,
      label: 'I miei agenti',
      icon: <Bot size={14} className="text-muted-foreground shrink-0" />,
    })
  }
  if (options.hasUnassigned) {
    items.push({
      value: UNASSIGNED,
      label: 'Da assegnare',
      icon: <UserRound size={14} className="text-muted-foreground shrink-0" />,
    })
  }
  for (const actor of options.others) {
    items.push({
      value: actor.handle,
      label: nameVia(actor),
      icon: <Avatar {...actor} size="xs" />,
    })
  }
  if (value && !items.some((item) => item.value === value)) {
    items.push({ value, label: `@${value}` })
  }
  return (
    <Choice
      compact
      className="min-w-44 flex-1 @2xl:max-w-[240px]"
      label="Filtra per responsabile"
      value={value}
      onChange={onChange}
      items={items}
    />
  )
}
