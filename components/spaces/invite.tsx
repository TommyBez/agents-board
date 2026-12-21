'use client'

import { Input } from '@ui-sdk/react/input'
import { ArrowRight, MailCheck, Send } from 'lucide-react'
import { useState } from 'react'

import { FIELD_CLASS } from '@/components/account/form-ui'
import { ActionForm } from '@/components/ui/action-form'
import { EMAIL_MAX_LENGTH } from '@/lib/accounts/credentials'
import { INVITE_TTL_MS } from '@/lib/accounts/invite-limits'
import { durationInItalian } from '@/lib/dates'
import { inviteParticipant } from '@/lib/spaces/actions'
import type { Side } from '@/lib/spaces/identity'
import { sideTitle } from '@/lib/spaces/model'

interface Props {
  space: string
  name: string
  email?: string
  side?: Side
  agents?: boolean
  resend?: boolean
}

export const InviteForm = ({ space, name, email = '', side = 'client', agents = true, resend = false }: Props) => {
  const [address, setAddress] = useState(email)
  const [part, setPart] = useState<Side>(side)
  const [allowed, setAllowed] = useState(agents)
  const [review, setReview] = useState(false)
  const [sent, setSent] = useState<string>()
  if (sent !== undefined) {
    return (
      <output className="flex items-start gap-2 text-sm text-emerald-800">
        <MailCheck size={18} className="shrink-0" />
        {sent}
        {!resend && (
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => {
              setAddress('')
              setSent(undefined)
              setReview(false)
            }}
          >
            Invita ancora
          </button>
        )}
      </output>
    )
  }
  if (!review) {
    return (
      <form
        className="flex min-w-0 flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          setReview(true)
        }}
      >
        <label className="label">
          Indirizzo email
          <Input
            className={FIELD_CLASS}
            type="email"
            placeholder="nome@azienda.it"
            required
            value={address}
            readOnly={resend}
            onChange={(e) => {
              setAddress(e.target.value)
            }}
            maxLength={EMAIL_MAX_LENGTH}
          />
        </label>
        <label className="label">
          Parte
          <select
            className={FIELD_CLASS}
            value={part}
            onChange={(e) => {
              setPart(e.target.value === 'team' ? 'team' : 'client')
            }}
          >
            <option value="client">Cliente · {name}</option>
            <option value="team">{sideTitle('team', name)}</option>
          </select>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0"
            checked={allowed}
            onChange={(e) => {
              setAllowed(e.target.checked)
            }}
          />
          Può collegare il proprio agente
        </label>
        <button type="submit" className="button primary min-h-10">
          Controlla invito <ArrowRight />
        </button>
      </form>
    )
  }
  return (
    <ActionForm
      action={async () => await inviteParticipant({ space, email: address, side: part, canConnect: allowed })}
      className="flex flex-col gap-3"
      onSuccess={({ notice }) => {
        setSent(notice)
      }}
    >
      <div className="bg-sidebar rounded-xl p-4 text-sm leading-relaxed">
        <h3 className="font-semibold">{address}</h3>
        <p className="mt-1">
          {name} · {part === 'team' ? sideTitle(part, name) : 'Cliente'}
        </p>
        <p className="mt-2">Accesso alla cronologia e ai file, scrittura{allowed ? ' e collegamento agenti' : ''}.</p>
        <p className="mt-2">Valido {durationInItalian(INVITE_TTL_MS)}. Sostituisce eventuali inviti precedenti a questo spazio.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="button"
          onClick={() => {
            setReview(false)
          }}
        >
          Modifica
        </button>
        <button type="submit" className="button primary flex-1">
          <Send />
          Invia invito
        </button>
      </div>
    </ActionForm>
  )
}
