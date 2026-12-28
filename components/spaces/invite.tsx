'use client'

import { Input } from '@ui-sdk/react/input'
import { MailCheck, Send } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useLayoutEffect, useState } from 'react'
import { z } from 'zod/mini'

import { FIELD_CLASS } from '@/components/account/form-ui'
import { ActionForm } from '@/components/ui/action-form'
import { ErrorNote } from '@/components/ui/error-note'
import { focusOnMount } from '@/components/ui/focus'
import { EMAIL_MAX_LENGTH } from '@/lib/accounts/credentials'
import { INVITE_TTL_MS } from '@/lib/accounts/invite-limits'
import { durationInItalian } from '@/lib/dates'
import { inviteParticipant } from '@/lib/spaces/actions'
import { isShared, SIDES } from '@/lib/spaces/identity'
import type { InvitationDraft } from '@/lib/spaces/invitations'
import { SIDE_NAME, spaceTitle } from '@/lib/spaces/model'
import type { SpaceOption } from '@/lib/spaces/model'
import { NEW_SPACE_PATH } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

const outcomeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), email: z.string(), side: z.enum(SIDES), channels: z.array(z.string()) }),
  z.object({ ok: z.literal(false), error: z.string() }),
])
type Review = z.infer<typeof outcomeSchema>

const requestReview = async (draft: InvitationDraft) => {
  const response = await fetch('/api/invitations/review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(draft),
  })
  if (!response.ok) {
    throw new Error(`Richiesta fallita (${response.status})`)
  }
  return outcomeSchema.parse(await response.json())
}

interface InviteFormProps {
  space?: SpaceOption
  choices?: SpaceOption[]
  email?: string
  request?: string
  onSent?: (notice: string) => void
}

export const InviteForm = ({ space, choices, email = '', request, onSent }: InviteFormProps) => {
  const blank: Partial<Pick<InvitationDraft, 'email'>> & Omit<InvitationDraft, 'email'> = {
    space: space?.path ?? '',
    canConnect: true,
    request,
  }
  const [typed, setTyped] = useState(blank)
  const draft: InvitationDraft = { ...typed, email: typed.email ?? email }
  const [returning, setReturning] = useState(false)
  const [sent, setSent] = useState<string>()
  useLayoutEffect(
    () => () => {
      setSent(undefined)
    },
    []
  )
  const destination = space ?? choices?.find(({ path }) => path === draft.space)

  if (sent !== undefined) {
    return (
      <div className="flex flex-col items-start gap-3">
        <SentInvitation notice={sent} />
        <button
          type="button"
          className="button"
          onClick={() => {
            setReturning(true)
            setSent(undefined)
          }}
        >
          Invita un’altra persona
        </button>
      </div>
    )
  }
  return (
    <Details
      draft={draft}
      change={(values) => {
        setTyped((current) => ({ ...current, ...values }))
      }}
      choices={choices}
      asksSide={destination !== undefined && isShared(destination)}
      focused={returning}
      destination={destination}
      onSent={
        onSent ??
        ((notice) => {
          setTyped(blank)
          setReturning(false)
          setSent(notice)
        })
      }
    />
  )
}

export const SentInvitation = ({ notice }: { notice: string }) => (
  <output ref={focusOnMount} tabIndex={-1} className="flex items-start gap-2 text-sm wrap-anywhere text-emerald-800 outline-none">
    <MailCheck size={18} aria-hidden className="shrink-0" />
    {notice}
  </output>
)

interface DetailsProps {
  draft: InvitationDraft
  change: (values: Partial<InvitationDraft>) => void
  choices?: SpaceOption[]
  asksSide: boolean
  focused: boolean
  destination?: SpaceOption
  onSent: (notice: string) => void
}

const Details = ({ draft, change, choices, asksSide, focused, destination, onSent }: DetailsProps) => {
  const router = useRouter()
  const [result, setResult] = useState<{ draft: InvitationDraft; review: Review }>()
  useEffect(() => {
    let current = true
    const check = async () => {
      try {
        const review = await requestReview(draft)
        if (current) {
          setResult({ draft, review })
        }
      } catch {
        if (current) {
          setResult({ draft, review: { ok: false, error: 'Controllo non riuscito. Riprova.' } })
        }
      }
    }
    const timer = setTimeout(() => {
      if (destination && draft.email.includes('@') && (!asksSide || draft.side)) {
        void check()
      }
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [draft, asksSide, destination])
  const review = result?.draft === draft ? result.review : undefined
  return (
    <ActionForm
      action={async () => (review?.ok === true ? await inviteParticipant(draft) : { ok: false, error: 'Verifica i dati dell’invito.' })}
      onSuccess={({ notice = '' }) => {
        onSent(notice)
      }}
      className="flex min-w-0 flex-col gap-4"
    >
      {choices && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <label className="label">
            Spazio
            <select
              className={FIELD_CLASS}
              required
              autoFocus={focused}
              value={draft.space}
              onChange={(event) => {
                if (event.target.value === NEW_SPACE_PATH) {
                  router.push(NEW_SPACE_PATH)
                  return
                }
                change({ space: event.target.value, side: undefined })
              }}
            >
              <option value="">Scegli uno spazio</option>
              {choices.map((choice) => (
                <option key={choice.id} value={choice.path}>
                  {spaceTitle(choice)}
                </option>
              ))}
              <option value={NEW_SPACE_PATH}>+ Nuovo spazio</option>
            </select>
          </label>
        </div>
      )}
      <label className="label">
        Indirizzo email
        <Input
          className={FIELD_CLASS}
          type="email"
          placeholder="nome@azienda.it"
          required
          autoFocus={focused && !choices}
          value={draft.email}
          onChange={(event) => {
            change({ email: event.target.value })
          }}
          maxLength={EMAIL_MAX_LENGTH}
        />
      </label>
      {asksSide && (
        <fieldset className="min-w-0">
          <legend className="label mb-1.5">Come entra?</legend>
          <div className="grid grid-cols-2 gap-2">
            {SIDES.map((side) => (
              <label
                key={side}
                className={cn(
                  'flex min-h-11 min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border bg-white px-3 text-sm font-medium',
                  'has-checked:border-primary has-checked:ring-primary has-checked:ring-1'
                )}
              >
                <input
                  type="radio"
                  name="side"
                  required
                  className="accent-primary size-4 shrink-0"
                  checked={draft.side === side}
                  onChange={() => {
                    change({ side })
                  }}
                />
                {SIDE_NAME[side]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label className="flex min-h-8 items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="accent-primary mt-0.5 size-4 shrink-0"
          checked={draft.canConnect}
          onChange={(event) => {
            change({ canConnect: event.target.checked })
          }}
        />
        Può collegare il proprio agente
      </label>
      {review && !review.ok && <ErrorNote error={review.error} />}
      {review?.ok === true && destination && (
        <>
          <div aria-live="polite" className="bg-sidebar space-y-2.5 rounded-xl p-4 text-sm leading-relaxed wrap-anywhere">
            <h3 className="text-[15px] font-semibold outline-none">
              {review.email} entra in {spaceTitle(destination)} come {SIDE_NAME[review.side]}
            </h3>
            <p>
              Vedrà {asksSide ? 'i canali pubblici' : 'tutti i canali pubblici del team'} con tutta la cronologia:{' '}
              {review.channels.join(', ')}. Questo invito non dà accesso ai canali privati né ad altri spazi.
            </p>
            <p>
              Può scrivere{draft.canConnect ? ' e collegare il proprio agente' : ', ma non collegare agenti'}. L’invito vale{' '}
              {durationInItalian(INVITE_TTL_MS)}.
            </p>
          </div>
          <button type="submit" className="button primary min-h-10">
            <Send aria-hidden />
            Invia invito in {spaceTitle(destination)}
          </button>
        </>
      )}
    </ActionForm>
  )
}
