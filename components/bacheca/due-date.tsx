'use client'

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
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useId } from 'react'
import { localDate } from '@/lib/tasks/fields'
import { tomorrow } from './format'

export function DueDate({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId()
  return (
    <div className="label">
      <label htmlFor={id}>Scadenza</label>
      <DatePicker
        locale="it-IT"
        value={value || null}
        onValueChange={(next) => onChange(typeof next === 'string' ? next : '')}
        weekStartsOn={1}
      >
        <div className="field flex h-10 items-center gap-1 py-0 pr-[5px] pl-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/15 has-aria-invalid:border-destructive">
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
              {(index) => <CalendarWeekday index={index} className="h-8 text-[12px] font-medium text-muted-foreground" />}
            </CalendarWeekdays>
            <CalendarWeeks>
              {(cell) => (
                <CalendarDay
                  value={cell.date}
                  className="h-9 w-full rounded-lg font-normal tabular-nums hover:bg-muted data-today:font-semibold data-today:text-primary data-outside:text-muted-foreground/60 data-selected:bg-primary data-selected:text-white"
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
