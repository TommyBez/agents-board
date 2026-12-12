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
  value: string
  onChange: (value: string) => void
  items: readonly ChoiceItem[]
  placeholder?: string
  disabled?: boolean
  className?: string
  searchable?: boolean
}

export function Choice({ label, showLabel, items, value, onChange, disabled, placeholder, className, searchable }: ChoiceProps) {
  const groups = new Map<string, ChoiceItem[]>()
  for (const item of items) {
    const group = item.group ?? ''
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(item)
  }
  const current = items.find((item) => item.value === value)
  const search = searchable ?? items.length > 9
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
        <SelectTrigger aria-label={showLabel ? undefined : label} title={current?.label ?? label} className="choice-trigger">
          {current?.icon}
          <SelectValue className="min-w-0 flex-1 truncate text-left" />
          <ChevronDown aria-hidden strokeWidth={1.9} className="choice-chevron" />
        </SelectTrigger>
        <SelectContent align="start" sideOffset={6} collisionPadding={10} className="surface choice-popup">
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
                <SelectItem key={key(item)} value={key(item)} label={item.label} disabled={item.disabled} className="choice-row">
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
