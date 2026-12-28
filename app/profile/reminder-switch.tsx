'use client'

import { Switch, SwitchThumb } from '@ui-sdk/react/switch'
import { useId, useOptimistic, useState, useTransition } from 'react'

import { attempt } from '@/components/ui/action-form'
import { ErrorNote } from '@/components/ui/error-note'
import { setEmailReminders } from '@/lib/spaces/actions'

interface ReminderSwitchProps {
  space: string
  title: string
  enabled: boolean
}

export const ReminderSwitch = ({ space, title, enabled }: ReminderSwitchProps) => {
  const switchId = useId()
  const [optimistic, setOptimistic] = useOptimistic(enabled)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const handleCheckedChange = (next: boolean) => {
    setError(null)
    startTransition(async () => {
      setOptimistic(next)
      const result = await attempt(async () => await setEmailReminders({ space, enabled: next }))
      if (!result.ok) {
        setError(result.error)
        return
      }
      setAnnouncement(next ? `Promemoria email attivi per ${title}.` : `Promemoria email disattivati per ${title}.`)
    })
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={switchId} className="min-w-0 flex-1 cursor-pointer text-sm font-medium wrap-anywhere">
          {title}
        </label>
        <div className="flex shrink-0 items-center gap-2.5">
          <span aria-hidden className="text-muted-foreground text-xs">
            {optimistic ? 'Attivi' : 'Disattivi'}
          </span>
          <Switch
            id={switchId}
            checked={optimistic}
            onCheckedChange={handleCheckedChange}
            disabled={pending}
            aria-busy={pending || undefined}
            aria-label={`Promemoria email per ${title}`}
            className="bg-input data-checked:bg-primary focus-visible:outline-ring relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
          >
            <SwitchThumb className="pointer-events-none block size-5 rounded-full bg-white shadow-sm transition-transform data-checked:translate-x-5 data-unchecked:translate-x-0" />
          </Switch>
        </div>
      </div>
      <output className="sr-only">{announcement}</output>
      <ErrorNote error={error} />
    </div>
  )
}
