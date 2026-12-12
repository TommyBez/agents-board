'use client'

import type { ReactNode } from 'react'
import {
  Select,
  SelectContent,
  SelectEmpty,
  SelectGroup,
  SelectGroupLabel,
  SelectInput,
  SelectItem,
  SelectItemIndicator,
  SelectLabel,
  SelectList,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Check, ChevronDown, Search } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface ChoiceItem {
  value: string
  label: string
  disabled?: boolean
  group?: string
  icon?: ReactNode
}

type ChoiceProps = {
  label: string
  showLabel?: boolean
  /** The smaller trigger used in toolbars and filters. */
  compact?: boolean
  value: string
  onChange: (value: string) => void
  items: readonly ChoiceItem[]
  placeholder?: string
  disabled?: boolean
  className?: string
}

/** The popup and row styles, shared with the project autocomplete. */
export const CHOICE_POPUP =
  'surface z-50 flex w-[max(var(--anchor-width),208px)] max-w-[min(calc(100vw-24px),var(--available-width))] max-h-[min(340px,var(--available-height))] flex-col rounded-xl p-1.5 text-sm outline-none'
export const CHOICE_ROW =
  'flex min-h-9 items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-sm leading-5 text-foreground outline-none pointer-coarse:min-h-[42px] data-highlighted:bg-muted data-selected:bg-accent/70 data-selected:font-medium data-selected:text-primary [&[data-selected][data-highlighted]]:bg-accent data-disabled:cursor-default data-disabled:opacity-50'

export function Choice({ label, showLabel, compact, items, value, onChange, disabled, placeholder, className }: ChoiceProps) {
  const groups = new Map<string, ChoiceItem[]>()
  for (const item of items) {
    const group = item.group ?? ''
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(item)
  }
  const current = items.find((item) => item.value === value)
  const search = items.length > 6
  // Empty string is a real choice in "All" and "Unassigned". The placeholder
  // instead represents an unselected value, e.g. adding another dependency.
  const key = (item: ChoiceItem) => 'option:' + item.value
  return (
    <div className={cn('min-w-0', showLabel && 'label', className)}>
      <Select<string>
        value={current ? key(current) : null}
        onValueChange={(next) => {
          if (next !== null) onChange(next.slice('option:'.length))
        }}
        disabled={disabled}
        placeholder={placeholder}
        items={items.map((item) => ({ value: key(item), label: item.label, disabled: item.disabled }))}
      >
        {showLabel && <SelectLabel>{label}</SelectLabel>}
        <SelectTrigger
          aria-label={showLabel ? undefined : label}
          title={current?.label ?? label}
          className={cn(
            'group/choice flex w-full min-w-0 items-center gap-2.5 rounded-lg border border-input bg-card px-3 text-foreground shadow-[0_1px_2px_#19235307] outline-none pointer-coarse:min-h-[42px] enabled:hover:border-[#b7bece] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/15 disabled:opacity-60 data-open:border-ring data-open:ring-2 data-open:ring-ring/15',
            compact ? 'h-9 text-[13px] font-medium' : 'h-10 text-sm font-normal',
          )}
        >
          {current?.icon}
          <SelectValue className="min-w-0 flex-1 truncate text-left" />
          <ChevronDown
            aria-hidden
            strokeWidth={1.9}
            className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-aria-expanded/choice:rotate-180"
          />
        </SelectTrigger>
        <SelectContent align="start" sideOffset={6} collisionPadding={10} className={CHOICE_POPUP}>
          {search && (
            <>
              <div className="mx-1.5 mb-1 flex shrink-0 items-center gap-2 border-b px-1.5">
                <Search size={15} className="shrink-0 text-muted-foreground" />
                <SelectInput
                  aria-label={`Cerca · ${label}`}
                  placeholder="Cerca…"
                  className="h-10 min-w-0 flex-1 text-sm outline-none focus-visible:outline-none"
                />
              </div>
              <SelectEmpty className="subtle px-3 py-4 text-center empty:p-0">Nessun risultato</SelectEmpty>
            </>
          )}
          <SelectList className="min-h-0 overflow-y-auto overscroll-contain">
            {Array.from(groups, ([name, options]) => {
              const rows = options.map((item) => (
                <SelectItem key={key(item)} value={key(item)} label={item.label} disabled={item.disabled} className={CHOICE_ROW}>
                  {item.icon}
                  <span className="min-w-0 flex-1 wrap-anywhere">{item.label}</span>
                  <SelectItemIndicator className="ml-auto shrink-0 text-primary">
                    <Check size={16} strokeWidth={2.2} />
                  </SelectItemIndicator>
                </SelectItem>
              ))
              return name ? (
                <SelectGroup key={name}>
                  <SelectGroupLabel className="eyebrow px-2.5 pt-2 pb-1">{name}</SelectGroupLabel>
                  {rows}
                </SelectGroup>
              ) : (
                rows
              )
            })}
          </SelectList>
        </SelectContent>
      </Select>
    </div>
  )
}
