'use client'

import { useId, useRef } from 'react'

import { ActionForm } from '@/components/ui/action-form'
import { resendInvite, revokeInvite } from '@/lib/spaces/actions'

interface InvitationEntryProps {
  space: string
  invitation: string
  email: string
  detail: string
  expiry?: string
  resend?: string
  revocable: boolean
}

export const InvitationEntry = ({ space, invitation, email, detail, expiry, resend, revocable }: InvitationEntryProps) => {
  const row = useRef<HTMLLIElement>(null)
  const addressId = useId()
  const target = { space, invitation }
  return (
    <li ref={row} tabIndex={-1} className="space-y-2 py-3 text-sm outline-none">
      <div className="space-y-0.5">
        <p id={addressId} className="font-medium wrap-anywhere">
          {email}
        </p>
        <p className="text-muted-foreground text-[13px]">{detail}</p>
        {expiry !== undefined && <p className="text-muted-foreground text-xs">{expiry}</p>}
      </div>
      <ActionForm
        action={async (form) => await (form.get('action') === 'revoke' ? revokeInvite(target) : resendInvite(target))}
        className="flex flex-wrap gap-2"
        onSuccess={() => {
          row.current?.focus()
        }}
      >
        {resend !== undefined && (
          <button type="submit" name="action" value="resend" className="button small" aria-describedby={addressId}>
            {resend}
          </button>
        )}
        {revocable && (
          <button type="submit" name="action" value="revoke" className="button small" aria-describedby={addressId}>
            Revoke invitation
          </button>
        )}
      </ActionForm>
    </li>
  )
}
