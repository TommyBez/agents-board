'use client'

import { Input } from '@ui-sdk/react/input'
import { LoaderCircle, MailCheck, Send } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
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
import { cn } from '@/lib/utils'

import { InlineSpaceForm } from './space-draft-form'

const NEW_SPACE = '__new__'

const outcomeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), email: z.string(), side: z.enum(SIDES), channels: z.array(z.string()) }),
  z.object({ ok: z.literal(false), error: z.string() }),
])
type Review = z.infer<typeof outcomeSchema>

interface ReviewOutcome {
  key: string
  review: Review
  retryable: boolean
}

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

const mergeChoices = (choices: SpaceOption[], created: SpaceOption[]) => [
  ...choices,
  ...created.filter((space) => !choices.some((choice) => choice.id === space.id)),
]

interface InviteFormProps {
  space?: SpaceOption
  choices?: SpaceOption[]
  email?: string
  request?: string
  onSent?: (notice: string) => void
}

export const InviteForm = ({ space, choices, email = '', request, onSent }: InviteFormProps) => {
  const lockedEmail = request !== undefined
  const blank: Partial<Pick<InvitationDraft, 'email'>> & Omit<InvitationDraft, 'email'> = {
    space: space?.path ?? '',
    canConnect: true,
    request,
  }
  const [typed, setTyped] = useState(blank)
  const [createdSpaces, setCreatedSpaces] = useState<SpaceOption[]>([])
  const draft: InvitationDraft = { ...typed, email: lockedEmail ? email : (typed.email ?? email), request }
  const [returning, setReturning] = useState(false)
  const [sent, setSent] = useState<string>()
  useLayoutEffect(
    () => () => {
      setSent(undefined)
    },
    []
  )
  const availableSpaces = choices ? mergeChoices(choices, createdSpaces) : undefined
  const destination = space ?? availableSpaces?.find(({ path }) => path === draft.space)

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
      lockedEmail={lockedEmail}
      change={(values) => {
        setTyped((current) => ({ ...current, ...values }))
      }}
      choices={availableSpaces}
      onSpaceCreated={(created) => {
        setCreatedSpaces((current) => mergeChoices(current, [created]))
      }}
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
  lockedEmail: boolean
  change: (values: Partial<InvitationDraft>) => void
  choices?: SpaceOption[]
  onSpaceCreated: (space: SpaceOption) => void
  asksSide: boolean
  focused: boolean
  destination?: SpaceOption
  onSent: (notice: string) => void
}

const useInvitationReview = (draft: InvitationDraft, ready: boolean) => {
  const [result, setResult] = useState<ReviewOutcome>()
  const [retry, setRetry] = useState({ key: '', count: 0 })

  const trimmedEmail = draft.email.trim()
  const spacePath = draft.space
  const sideChoice = draft.side
  const requestId = draft.request
  const reviewKey = `${spacePath}\0${trimmedEmail}\0${sideChoice ?? ''}\0${requestId ?? ''}`
  const retryCount = retry.key === reviewKey ? retry.count : 0

  useEffect(() => {
    let current = true
    const check = async () => {
      try {
        const review = await requestReview({
          space: spacePath,
          email: trimmedEmail,
          side: sideChoice,
          canConnect: true,
          request: requestId,
        })
        if (current) {
          setResult({ key: reviewKey, review, retryable: false })
        }
      } catch {
        if (current) {
          setResult({ key: reviewKey, review: { ok: false, error: 'Controllo non riuscito.' }, retryable: true })
        }
      }
    }
    const timer = ready
      ? setTimeout(
          () => {
            void check()
          },
          retryCount > 0 ? 0 : 250
        )
      : undefined
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [ready, reviewKey, spacePath, trimmedEmail, sideChoice, requestId, retryCount])

  const matched = ready && result?.key === reviewKey ? result : undefined
  const retryReview = () => {
    setResult(undefined)
    setRetry({ key: reviewKey, count: retryCount + 1 })
  }
  return {
    review: matched?.review,
    verifying: ready && matched === undefined,
    retryable: matched?.retryable === true,
    retryReview,
  }
}

interface SpacePickerProps {
  formId: string
  choices: SpaceOption[]
  selected: string
  focused: boolean
  creatingSpace: boolean
  onSelect: (space: string) => void
  onStartCreate: () => void
  onCreated: (space: SpaceOption) => void
  onCancelCreate: () => void
}

const SpacePicker = ({
  formId,
  choices,
  selected,
  focused,
  creatingSpace,
  onSelect,
  onStartCreate,
  onCreated,
  onCancelCreate,
}: SpacePickerProps) => {
  const spaceSelect = useRef<HTMLSelectElement>(null)
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <label className="label">
        Spazio
        <select
          ref={spaceSelect}
          form={creatingSpace ? undefined : formId}
          className={FIELD_CLASS}
          required={!creatingSpace}
          autoFocus={focused}
          value={creatingSpace ? NEW_SPACE : selected}
          onChange={(event) => {
            if (event.target.value === NEW_SPACE) {
              onStartCreate()
              return
            }
            onSelect(event.target.value)
          }}
        >
          <option value="">Scegli uno spazio</option>
          {choices.map((choice) => (
            <option key={choice.id} value={choice.path}>
              {spaceTitle(choice)}
            </option>
          ))}
          <option value={NEW_SPACE}>+ Nuovo spazio</option>
        </select>
      </label>
      {creatingSpace && (
        <InlineSpaceForm
          onCreated={(created) => {
            onCreated(created)
            spaceSelect.current?.focus()
          }}
          onCancel={() => {
            onCancelCreate()
            spaceSelect.current?.focus()
          }}
        />
      )}
    </div>
  )
}

const AccessSummary = ({
  review,
  destination,
  asksSide,
  canConnect,
}: {
  review: Extract<Review, { ok: true }>
  destination: SpaceOption
  asksSide: boolean
  canConnect: boolean
}) => (
  <div aria-live="polite" className="bg-sidebar space-y-1.5 rounded-xl p-3.5 text-sm wrap-anywhere">
    <h3 className="font-semibold outline-none">
      {review.email} entra in {spaceTitle(destination)} come {SIDE_NAME[review.side]}
    </h3>
    <p className="text-secondary-foreground text-[13px] leading-snug">
      {asksSide ? 'Canali pubblici' : 'Canali pubblici del team'} (con cronologia): {review.channels.join(', ')}. Esclusi canali privati e
      altri spazi.
    </p>
    <p className="text-muted-foreground text-[13px] leading-snug">
      {canConnect ? 'Può scrivere e collegare il proprio agente' : 'Può scrivere, senza collegare agenti'} · Valido{' '}
      {durationInItalian(INVITE_TTL_MS)}.
    </p>
  </div>
)

const Details = ({ draft, lockedEmail, change, choices, onSpaceCreated, asksSide, focused, destination, onSent }: DetailsProps) => {
  const formId = useId()
  const [creatingSpace, setCreatingSpace] = useState(false)
  const ready = !creatingSpace && destination !== undefined && draft.email.trim().includes('@') && (!asksSide || draft.side !== undefined)
  const { review, verifying, retryable, retryReview } = useInvitationReview(draft, ready)
  const blocked = review?.ok !== true

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {choices && (
        <SpacePicker
          formId={formId}
          choices={choices}
          selected={draft.space}
          focused={focused}
          creatingSpace={creatingSpace}
          onSelect={(space) => {
            setCreatingSpace(false)
            change({ space, side: undefined })
          }}
          onStartCreate={() => {
            setCreatingSpace(true)
          }}
          onCreated={(created) => {
            onSpaceCreated(created)
            setCreatingSpace(false)
            change({ space: created.path, side: undefined })
          }}
          onCancelCreate={() => {
            setCreatingSpace(false)
          }}
        />
      )}
      <ActionForm
        id={formId}
        action={async () => (review?.ok === true ? await inviteParticipant(draft) : { ok: false, error: 'Verifica i dati dell’invito.' })}
        onSuccess={({ notice = '' }) => {
          onSent(notice)
        }}
        className="flex min-w-0 flex-col gap-4"
      >
        <label className="label">
          Indirizzo email
          <Input
            className={FIELD_CLASS}
            type="email"
            placeholder="nome@azienda.it"
            required
            readOnly={lockedEmail}
            autoFocus={focused && !choices}
            value={draft.email}
            onChange={
              lockedEmail
                ? undefined
                : (event) => {
                    change({ email: event.target.value })
                  }
            }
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
        {verifying && (
          <p aria-live="polite" className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
            <LoaderCircle aria-hidden size={14} className="animate-spin" />
            Verifica dell’invito…
          </p>
        )}
        {review && !review.ok && <ErrorNote error={review.error} retry={retryable ? retryReview : undefined} />}
        {review?.ok === true && destination && (
          <AccessSummary review={review} destination={destination} asksSide={asksSide} canConnect={draft.canConnect} />
        )}
        <button type="submit" disabled={blocked} className="button primary min-h-10">
          <Send aria-hidden />
          {destination ? `Invia invito in ${spaceTitle(destination)}` : 'Invia invito'}
        </button>
      </ActionForm>
    </div>
  )
}
