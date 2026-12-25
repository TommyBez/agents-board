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
import type { ReactNode } from 'react'

import { Avatar } from '@/components/ui/avatar'
import type { AvatarProps } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'

export interface Controlled<Value> {
  value: Value
  onChange: (value: Value) => void
}

export const fieldsOf =
  <Fields extends object>({ value, onChange }: Controlled<Fields>) =>
  <Key extends keyof Fields>(key: Key): Controlled<Fields[Key]> => ({
    value: value[key],
    onChange: (next) => {
      onChange({ ...value, [key]: next })
    },
  })

export interface ChoiceItem<Value extends string = string> {
  value: Value
  label: string
  disabled?: boolean
  group?: string
  icon?: ReactNode
}

export interface ChoiceProps<Value extends string = string> {
  label: string
  showLabel?: boolean
  compact?: boolean
  value: NoInfer<Value>
  onChange: (value: Value) => void
  items: readonly ChoiceItem<Value>[]
  placeholder?: string
  disabled?: boolean
  className?: string
}

export const actorItem = (actor: AvatarProps, label = `${actor.name} (@${actor.handle})`): ChoiceItem => ({
  value: actor.handle,
  label,
  icon: <Avatar {...actor} size="xs" />,
})

export const CHOICE_POPUP =
  'surface z-50 flex w-[max(var(--anchor-width),208px)] max-w-[min(calc(100vw-24px),var(--available-width))] max-h-[min(340px,var(--available-height))] flex-col rounded-xl p-1.5 text-sm outline-none'
export const CHOICE_ROW =
  'flex min-h-9 items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-sm leading-5 text-foreground outline-none pointer-coarse:min-h-[42px] data-highlighted:bg-muted data-selected:bg-accent/70 data-selected:font-medium data-selected:text-primary [&[data-selected][data-highlighted]]:bg-accent data-disabled:cursor-default data-disabled:opacity-50'

export const Choice = <Value extends string>({
  label,
  showLabel = false,
  compact = !showLabel,
  items,
  value,
  onChange,
  disabled,
  placeholder,
  className,
}: ChoiceProps<Value>) => {
  const groups = [...new Set(items.map(({ group }) => group))]
  const current = items.find((item) => item.value === value)
  const search = items.length > 6
  const key = (item: ChoiceItem<Value>) => `option:${item.value}`
  return (
    <div className={cn('min-w-0', showLabel && 'label', className)}>
      <Select
        value={current ? key(current) : null}
        onValueChange={(next) => {
          const chosen = items.find((item) => key(item) === next)
          if (chosen) {
            onChange(chosen.value)
          }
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
            'group/choice border-input bg-card text-foreground focus-visible:border-ring focus-visible:ring-ring/15 data-open:border-ring data-open:ring-ring/15 flex w-full min-w-0 items-center gap-2.5 rounded-lg border px-3 shadow-[0_1px_2px_#19235307] outline-none focus-visible:ring-2 enabled:hover:border-[#b7bece] disabled:opacity-60 data-open:ring-2 pointer-coarse:min-h-[42px]',
            compact ? 'h-9 text-[13px] font-medium' : 'h-10 text-sm font-normal'
          )}
        >
          {current?.icon}
          <SelectValue className="min-w-0 flex-1 truncate text-left" />
          <ChevronDown
            aria-hidden
            strokeWidth={1.9}
            className="text-muted-foreground ml-auto size-4 shrink-0 transition-transform duration-150 group-aria-expanded/choice:rotate-180"
          />
        </SelectTrigger>
        <SelectContent align="start" sideOffset={6} collisionPadding={10} className={CHOICE_POPUP}>
          {search && (
            <>
              <div className="mx-1.5 mb-1 flex shrink-0 items-center gap-2 border-b px-1.5">
                <Search size={15} className="text-muted-foreground shrink-0" />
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
            {groups.map((group) => {
              const rows = items
                .filter((item) => item.group === group)
                .map((item) => (
                  <SelectItem key={key(item)} value={key(item)} label={item.label} disabled={item.disabled} className={CHOICE_ROW}>
                    {item.icon}
                    <span className="min-w-0 flex-1 wrap-anywhere">{item.label}</span>
                    <SelectItemIndicator className="text-primary ml-auto shrink-0">
                      <Check size={16} strokeWidth={2.2} />
                    </SelectItemIndicator>
                  </SelectItem>
                ))
              return group === undefined ? (
                rows
              ) : (
                <SelectGroup key={group}>
                  <SelectGroupLabel className="eyebrow px-2.5 pt-2 pb-1">{group}</SelectGroupLabel>
                  {rows}
                </SelectGroup>
              )
            })}
          </SelectList>
        </SelectContent>
      </Select>
    </div>
  )
}
