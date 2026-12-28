import { Columns3, List, Search, SlidersHorizontal, X } from 'lucide-react'
import { Suspense, use } from 'react'

import { Avatar } from '@/components/ui/avatar'
import { nameVia } from '@/lib/mentions'
import type { Directory, WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'

import { DirectoryChannelSelect } from './channel-select'
import { Choice } from './choice'
import { UNASSIGNED } from './task-filters'
import type { StatusFilter, TaskFilters } from './task-filters'

export type TaskLayout = 'list' | 'kanban'

interface MoreFiltersProps {
  filters: TaskFilters
  onChange: (patch: Partial<TaskFilters>) => void
  hidden: { channel: boolean; person: boolean; project: boolean }
  directory: Promise<Directory>
  actors: Promise<WorkspaceActor[]>
  related: Set<string>
  projects: string[]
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
  const { filters, onChange } = more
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
          label="Stato e priorità"
          value={filters.status}
          onChange={(value) => {
            onChange({ status: value })
          }}
          compact
          className="@xl:w-[165px]"
          items={statusItems}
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
          onClick={onToggle}
        >
          <SlidersHorizontal />
        </button>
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
      {(expanded || onReset) && (
        <div className="flex flex-wrap gap-2">
          {expanded && <MoreFilters {...more} />}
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

const MoreFilters = ({ filters, onChange, hidden, directory, actors, related, projects }: MoreFiltersProps) => {
  const setPerson = (person: string) => {
    onChange({ person })
  }
  return (
    <>
      {!hidden.channel && (
        <DirectoryChannelSelect
          directory={directory}
          compact
          className="min-w-40 flex-1"
          label="Filtra per canale"
          all="Tutti i canali"
          value={filters.scope}
          onChange={(scope) => {
            onChange({ scope, person: '', project: '' })
          }}
        />
      )}
      {!hidden.person && (
        <Suspense fallback={<PersonFilter people={[]} value={filters.person} onChange={setPerson} disabled />}>
          <RelatedPeople actors={actors} related={related} value={filters.person} onChange={setPerson} />
        </Suspense>
      )}
      {!hidden.project && (
        <Choice
          compact
          className="min-w-40 flex-1"
          label="Filtra per progetto"
          value={filters.project}
          onChange={(project) => {
            onChange({ project })
          }}
          items={[{ value: '', label: 'Tutti i progetti' }, ...projects.map((name) => ({ value: name, label: name }))]}
        />
      )}
    </>
  )
}

interface PersonFilterProps {
  value: string
  onChange: (value: string) => void
}

const RelatedPeople = ({ actors, related, ...filter }: PersonFilterProps & { actors: Promise<WorkspaceActor[]>; related: Set<string> }) => (
  <PersonFilter {...filter} people={use(actors).filter((actor) => related.has(actor.handle))} />
)

const PersonFilter = ({ people, value, onChange, disabled }: PersonFilterProps & { people: WorkspaceActor[]; disabled?: boolean }) => (
  <Choice
    compact
    className="min-w-44 flex-1"
    label="Filtra per responsabile"
    value={value}
    onChange={onChange}
    disabled={disabled}
    items={[
      { value: '', label: 'Tutti i responsabili' },
      { value: UNASSIGNED, label: 'Da assegnare' },
      ...people.map((actor) => ({ value: actor.handle, label: nameVia(actor), icon: <Avatar {...actor} size="xs" /> })),
    ]}
  />
)
