'use client'

import { useFormStatus } from 'react-dom'

import { SECONDARY_BUTTON } from '@/components/account/form-ui'
import { useSubmission } from '@/components/ui/action-form'
import type { ActionResult } from '@/lib/action-result'
import { cn } from '@/lib/utils'

export interface AdminAction {
  label: string
  pendingLabel?: string
  danger?: boolean
  action: () => Promise<ActionResult>
}

export const ActionButtons = ({ actions }: { actions: AdminAction[] }) => {
  const { form, error } = useSubmission(async (data) => await actions[Number(data.get('action'))].action())
  return (
    <form {...form} className="inline-flex flex-col items-end gap-1">
      <span className="flex flex-wrap gap-2">
        {actions.map((action, index) => (
          <ActionButton key={action.label} {...action} value={String(index)} />
        ))}
      </span>
      {error !== null && (
        <span role="alert" className="text-destructive max-w-56 text-right text-xs">
          {error}
        </span>
      )}
    </form>
  )
}

const ActionButton = ({ value, label, pendingLabel = '…', danger = false }: AdminAction & { value: string }) => {
  const { pending, data } = useFormStatus()
  return (
    <button type="submit" name="action" value={value} disabled={pending} className={cn(SECONDARY_BUTTON, danger && 'text-destructive')}>
      {pending && data?.get('action') === value ? pendingLabel : label}
    </button>
  )
}
