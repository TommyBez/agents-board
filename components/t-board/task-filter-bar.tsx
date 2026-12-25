import { Columns3, List, Search, SlidersHorizontal, X } from 'lucide-react'
import { useState } from 'react'

import { nameVia } from '@/lib/mentions'
import { concerns } from '@/lib/tasks/overview'
import type { ChatTask } from '@/lib/types'
import { cn } from '@/lib/utils'

import { actorItem, Choice } from './choice'
import type { Controlled } from './choice'
import { ChannelSelect, DirectoryChoice } from './directory-choice'
import type { TaskBoardMode } from './task-board'
import { isFiltering, STATUS_FILTERS, UNASSIGNED } from './task-filters'
import type { TaskFilters } from './task-filters'
import type { ProjectOverview } from './task-progress'

const LAYOUTS = [
  { value: 'list', title: 'Elenco', Icon: List },
  { value: 'kanban', title: 'Kanban', Icon: Columns3 },
] as const
export type TaskLayout = (typeof LAYOUTS)[number]['value']

interface TaskFilterBarProps extends Controlled<TaskFilters> {
  kind: TaskBoardMode['kind']
  tasks: ChatTask[]
  projects: ProjectOverview[]
  onReset: () => void
  layout: TaskLayout
  onLayout: (layout: TaskLayout) => void
}

export const TaskFilterBar = ({ kind, tasks, projects, value: filters, onChange, onReset, layout, onLayout }: TaskFilterBarProps) => {
  const [expanded, setExpanded] = useState(false)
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
              onChange({ ...filters, query: e.target.value })
            }}
          />
        </label>
        <Choice
          label="Stato e priorità"
          value={filters.status}
          onChange={(status) => {
            onChange({ ...filters, status })
          }}
          compact
          className="@xl:w-[165px]"
          items={STATUS_FILTERS}
        />
        <button
          type="button"
          className={cn(
            'button h-full px-3',
            (expanded || filters.person || filters.project || filters.scope) && 'border-primary/25 bg-accent text-primary'
          )}
          aria-pressed={expanded}
          aria-label="Altri filtri"
          title="Altri filtri"
          onClick={() => {
            setExpanded(!expanded)
          }}
        >
          <SlidersHorizontal />
        </button>
        <div className="bg-muted ml-auto flex h-full rounded-lg p-0.5">
          {LAYOUTS.map(({ value, title, Icon }) => (
            <button
              type="button"
              key={value}
              className="filter-btn"
              title={title}
              aria-label={title}
              aria-pressed={layout === value}
              onClick={() => {
                onLayout(value)
              }}
            >
              <Icon />
            </button>
          ))}
        </div>
      </div>
      {expanded && (
        <div className="flex flex-wrap gap-2">
          {kind !== 'channel' && (
            <ChannelSelect
              compact
              className="min-w-40 flex-1"
              label="Filtra per canale"
              all="Tutti i canali"
              value={filters.scope}
              onChange={(scope) => {
                onChange({ ...filters, scope, person: '', project: '' })
              }}
            />
          )}
          {kind !== 'person' && (
            <DirectoryChoice
              compact
              className="min-w-44 flex-1"
              label="Filtra per responsabile"
              value={filters.person}
              onChange={(person) => {
                onChange({ ...filters, person })
              }}
              fixed={[
                { value: '', label: 'Tutti i responsabili' },
                { value: UNASSIGNED, label: 'Da assegnare' },
              ]}
            >
              {({ everyone: { agents, people } }) =>
                [...agents, ...people]
                  .filter(({ handle }) => tasks.some((task) => concerns(task, handle)))
                  .map((actor) => actorItem(actor, nameVia(actor)))
              }
            </DirectoryChoice>
          )}
          {kind !== 'project' && (
            <Choice
              compact
              className="min-w-40 flex-1"
              label="Filtra per progetto"
              value={filters.project}
              onChange={(project) => {
                onChange({ ...filters, project })
              }}
              items={[{ value: '', label: 'Tutti i progetti' }, ...projects.map(({ name }) => ({ value: name, label: name }))]}
            />
          )}
          {isFiltering(filters) && (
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
