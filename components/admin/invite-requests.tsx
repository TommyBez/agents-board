'use client'

import { useLayoutEffect, useState } from 'react'

import { SECONDARY_BUTTON } from '@/components/account/form-ui'
import { InviteForm, SentInvitation } from '@/components/spaces/invite'
import type { ActionResult } from '@/lib/action-result'
import type { RequestRow } from '@/lib/admin'
import { formatDate } from '@/lib/dates'
import type { SpaceOption } from '@/lib/spaces/model'
import { cn } from '@/lib/utils'

import { ActionButtons } from './action-buttons'

interface InviteRequestsProps {
  requests: RequestRow[]
  choices: SpaceOption[]
  reject: (id: string) => Promise<ActionResult>
}

export const InviteRequests = ({ requests, choices, reject }: InviteRequestsProps) => {
  const [approving, setApproving] = useState<string>()
  const [sent, setSent] = useState<string>()
  useLayoutEffect(
    () => () => {
      setSent(undefined)
    },
    []
  )
  return (
    <>
      {sent !== undefined && <SentInvitation key={sent} notice={sent} />}
      {requests.length > 0 && (
        <section aria-labelledby="requests-title" className="flex flex-col gap-3">
          <h2 id="requests-title" className="text-lg font-semibold">
            Richieste di invito <span className="text-muted-foreground font-normal">({requests.length})</span>
          </h2>
          <ul className="divide-border border-border flex flex-col divide-y rounded-md border">
            {requests.map((request) => (
              <Request
                key={request.id}
                request={request}
                choices={choices}
                reject={reject.bind(null, request.id)}
                open={approving === request.id}
                toggle={(open) => {
                  setSent(undefined)
                  setApproving(open ? request.id : undefined)
                }}
                onSent={(notice) => {
                  setApproving(undefined)
                  setSent(notice)
                }}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

interface RequestProps {
  request: RequestRow
  choices: SpaceOption[]
  reject: () => Promise<ActionResult>
  open: boolean
  toggle: (open: boolean) => void
  onSent: (notice: string) => void
}

const Request = ({ request: { id, name, email, note, createdAt }, choices, reject, open, toggle, onSent }: RequestProps) => {
  const person = `richiesta-${id}`
  return (
    <li className={cn('grid gap-3 p-3', open ? 'sm:grid-cols-2 sm:gap-5' : 'sm:grid-cols-[minmax(0,1fr)_auto]')}>
      <div className="flex min-w-0 flex-col gap-0.5 text-sm wrap-anywhere">
        <p id={person} className="font-medium">
          {name === null ? email : `${name} · ${email}`}
        </p>
        {note !== null && <p className="text-secondary-foreground leading-relaxed whitespace-pre-line">{note}</p>}
        <p className="text-muted-foreground text-xs">Richiesta il {formatDate(createdAt)}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <fieldset aria-labelledby={person} className="flex min-w-0 flex-wrap items-start gap-2">
          <button
            type="button"
            className={cn(SECONDARY_BUTTON, 'aria-expanded:bg-secondary')}
            aria-expanded={open}
            onClick={() => {
              toggle(!open)
            }}
          >
            Approva
          </button>
          <ActionButtons actions={[{ label: 'Rifiuta', danger: true, action: reject }]} />
        </fieldset>
        {open && <InviteForm choices={choices} email={email} request={id} onSent={onSent} />}
      </div>
    </li>
  )
}
