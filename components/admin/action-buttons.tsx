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

const chosenAction = (actions: AdminAction[], form: FormData) => {
  const label = form.get('action')
  const chosen = actions.find((action) => action.label === label)
  if (!chosen) {
    throw new Error('Unknown admin action', { cause: label })
  }
  return chosen
}

export const ActionButtons = ({ actions }: { actions: AdminAction[] }) => {
  const { form, error } = useSubmission(async (data) => await chosenAction(actions, data).action())
  return (
    <form {...form} className="inline-flex flex-col items-end gap-1">
      <span className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <ActionButton key={action.label} {...action} />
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

const ActionButton = ({ label, pendingLabel = '…', danger = false }: AdminAction) => {
  const { pending, data } = useFormStatus()
  return (
    <button type="submit" name="action" value={label} disabled={pending} className={cn(SECONDARY_BUTTON, danger && 'text-destructive')}>
      {pending && data?.get('action') === label ? pendingLabel : label}
    </button>
  )
}
