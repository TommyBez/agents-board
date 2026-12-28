import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteLabel,
  AutocompleteList,
} from '@ui-sdk/react/autocomplete'
import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  DatePicker,
  DatePickerClear,
  DatePickerContent,
  DatePickerInput,
  DatePickerPreset,
  DatePickerTrigger,
} from '@ui-sdk/react/date-picker'
import { CalendarDays, ChevronLeft, ChevronRight, Flag, X } from 'lucide-react'
import { Suspense, useId } from 'react'
import type { ReactNode } from 'react'

import { ErrorNote } from '@/components/ui/error-note'
import { snippet } from '@/lib/messages/snippet'
import { MAX_PROJECT, PRIORITIES } from '@/lib/tasks/labels'
import type { TaskFields } from '@/lib/tasks/labels'
import { MAX_NEEDS } from '@/lib/tasks/limits'
import type { NeedOrigins } from '@/lib/tasks/plan-step'
import type { TasksPage } from '@/lib/tasks/queries'
import type { ChatTask } from '@/lib/types'
import { cn } from '@/lib/utils'

import { Choice, CHOICE_POPUP, CHOICE_ROW } from './choice'
import { localDate, tomorrow } from './format'
import { paged, Pages, useItems } from './paged'
import type { Paged } from './paged'
import { PRIORITY_NAMES, PRIORITY_TONES } from './task-labels'
import { tasksPage } from './tasks-page'

const ProjectSuggestions = ({ list }: { list: TaskList }) => {
  const projects = [
    ...new Set(
      useItems(list)
        .map((task) => task.project)
        .filter(Boolean)
    ),
  ]
  return (
    projects.length > 0 && (
      <AutocompleteContent sideOffset={6} collisionPadding={10} className={CHOICE_POPUP}>
        <AutocompleteList className="overflow-y-auto">
          {projects.map((name) => (
            <AutocompleteItem className={CHOICE_ROW} key={name} value={name}>
              {name}
            </AutocompleteItem>
          ))}
        </AutocompleteList>
      </AutocompleteContent>
    )
  )
}

export const ProjectInput = ({ value, onChange, list }: { value: string; onChange: (project: string) => void; list: TaskList }) => (
  <Autocomplete value={value} onValueChange={onChange} openOnFocus>
    <div className="label">
      <AutocompleteLabel>Progetto</AutocompleteLabel>
      <AutocompleteInput className="field h-10 px-3" placeholder="Nessuno" maxLength={MAX_PROJECT} />
    </div>
    <Suspense fallback={null}>
      <ProjectSuggestions list={list} />
    </Suspense>
  </Autocomplete>
)

interface FieldInputsProps {
  fields: TaskFields
  onChange: (fields: Partial<TaskFields>) => void
  list: TaskList
  withDue?: boolean
  withProject?: boolean
}

export const FieldInputs = ({ fields, onChange, list, withDue = true, withProject = true }: FieldInputsProps) => (
  <>
    {withProject && (
      <ProjectInput
        value={fields.project}
        onChange={(project) => {
          onChange({ project })
        }}
        list={list}
      />
    )}
    <Choice
      label="Priorità"
      showLabel
      value={fields.priority}
      onChange={(priority) => {
        onChange({ priority })
      }}
      items={PRIORITIES.map((value) => ({
        value,
        label: PRIORITY_NAMES[value],
        icon: <Flag size={14} className={cn('shrink-0', PRIORITY_TONES[value])} fill="currentColor" />,
      }))}
    />
    {withDue && (
      <DueDate
        value={fields.due}
        onChange={(due) => {
          onChange({ due })
        }}
      />
    )}
  </>
)

export const NeedsInput = ({
  choices,
  value,
  onChange,
  origins,
  channel,
}: {
  choices: { id: string; text: string }[]
  value: string[]
  onChange: (value: string[]) => void
  origins?: Readonly<NeedOrigins>
  channel?: string
}) => {
  if (!choices.length && !value.length) {
    return null
  }
  const rest = choices.filter((item) => !value.includes(item.id))
  return (
    <div className="space-y-2">
      <Choice
        label="Dipendenze"
        showLabel
        value=""
        disabled={!rest.length || value.length >= MAX_NEEDS}
        onChange={(next) => {
          onChange([...value, next])
        }}
        placeholder={value.length ? 'Aggiungi dipendenza' : 'Nessuna'}
        items={rest.map(({ id, text }) => ({ value: id, label: snippet(text).slice(0, 100) }))}
      />
      {value.map((id) => {
        const origin = origins?.[id]
        const choice = choices.find((item) => item.id === id)
        const incompatible = !choice && origin !== undefined && channel !== undefined && origin.channel !== channel
        const name = snippet(choice?.text ?? origin?.text ?? id)
        return (
          <div
            key={id}
            className={cn(
              'flex items-center gap-2 rounded-md pr-1 pl-2.5 text-[13px]',
              incompatible ? 'border border-amber-300 bg-amber-50 text-amber-950' : 'bg-muted'
            )}
          >
            <span className={cn('shrink-0', incompatible ? 'font-medium text-amber-900' : 'text-muted-foreground')}>Dopo</span>
            <span className="min-w-0 flex-1 truncate">{name}</span>
            {incompatible && <span className="shrink-0 text-xs text-amber-900">da #{origin.channel}</span>}
            <button
              type="button"
              className="icon-btn size-7"
              aria-label={`Rimuovi dipendenza ${name}`}
              onClick={() => {
                onChange(value.filter((key) => key !== id))
              }}
            >
              <X />
            </button>
          </div>
        )
      })}
    </div>
  )
}

export const DueDate = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => {
  const id = useId()
  return (
    <div className="label">
      <label htmlFor={id}>Scadenza</label>
      <DatePicker
        locale="it-IT"
        value={value || null}
        onValueChange={(next) => {
          onChange(typeof next === 'string' ? next : '')
        }}
        weekStartsOn={1}
      >
        <div className="field focus-within:border-ring focus-within:ring-ring/15 has-aria-invalid:border-destructive flex h-10 items-center gap-1 py-0 pr-[5px] pl-3 focus-within:ring-2">
          <DatePickerInput
            id={id}
            aria-label="Scadenza"
            placeholder="Nessuna"
            className="h-full min-w-0 flex-1 outline-none focus-visible:outline-none"
          />
          <DatePickerTrigger className="icon-btn size-8" aria-label="Apri calendario">
            <CalendarDays />
          </DatePickerTrigger>
        </div>
        <DatePickerContent
          sideOffset={6}
          align="end"
          collisionPadding={10}
          className="surface z-50 max-h-[var(--available-height)] w-[min(316px,calc(100vw-24px))] overflow-auto rounded-xl p-3 text-sm outline-none"
        >
          <div className="mb-2 flex items-center justify-between">
            <CalendarPrevious className="icon-btn" aria-label="Mese precedente">
              <ChevronLeft />
            </CalendarPrevious>
            <CalendarHeading className="font-semibold capitalize" />
            <CalendarNext className="icon-btn" aria-label="Mese successivo">
              <ChevronRight />
            </CalendarNext>
          </div>
          <CalendarGrid className="w-full table-fixed text-center">
            <CalendarWeekdays>
              {(index) => <CalendarWeekday index={index} className="text-muted-foreground h-8 text-[12px] font-medium" />}
            </CalendarWeekdays>
            <CalendarWeeks>
              {(cell) => (
                <CalendarDay
                  value={cell.date}
                  className="hover:bg-muted data-today:not-data-selected:text-primary data-outside:text-muted-foreground/60 data-selected:bg-primary h-9 w-full rounded-lg font-normal tabular-nums data-selected:text-white data-today:font-semibold"
                />
              )}
            </CalendarWeeks>
          </CalendarGrid>
          <div className="mt-2 flex items-center gap-1 border-t pt-2">
            <DatePickerPreset className="filter-btn" value={localDate()}>
              Oggi
            </DatePickerPreset>
            <DatePickerPreset className="filter-btn" value={localDate(tomorrow())}>
              Domani
            </DatePickerPreset>
            <DatePickerClear className="icon-btn ml-auto" aria-label="Togli scadenza" title="Togli scadenza">
              <X />
            </DatePickerClear>
          </div>
        </DatePickerContent>
      </DatePicker>
    </div>
  )
}

export type TaskList = Paged<TasksPage>

export const taskList = (space: string, channel: string, first?: TasksPage | Promise<TasksPage>): TaskList =>
  paged(
    (after) => `/api/spazi/${space}/tasks?${new URLSearchParams(after === undefined ? { channel } : { channel, dopo: after })}`,
    tasksPage,
    first
  )

interface ChannelTasksProps {
  list: TaskList
  onChange: (list: TaskList) => void
  label?: string
  children: (tasks: ChatTask[], loaded: boolean) => ReactNode
}

export const ChannelTasks = ({ list, onChange, label = 'Carica altri', children }: ChannelTasksProps) => (
  <Suspense fallback={children([], false)}>
    <Pages list={list} onChange={onChange} label={label}>
      {(pages, denied) => (
        <>
          {children(
            pages.flatMap((page) => page.items),
            true
          )}
          {denied && <ErrorNote error="Canale non disponibile." />}
        </>
      )}
    </Pages>
  </Suspense>
)
