'use client'

import { toast } from '@ui-sdk/react/toast'
import { ArrowRight, UserPlus } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'

import { addChannelMember } from '@/lib/channels/actions'
import type { Side } from '@/lib/spaces/identity'
import type { Contact } from '@/lib/spaces/membership'
import { sideTitle } from '@/lib/spaces/model'
import { accessPath } from '@/lib/spaces/routes'
import { retryDecisionDelivery, sendDecision, withdrawDecision } from '@/lib/tasks/actions'
import { CHOICES, contactRecovery, isChoice } from '@/lib/tasks/decision-state'
import type { Choice, ContactRecovery, RecoveryPermissions } from '@/lib/tasks/decision-state'
import type { DecisionSide } from '@/lib/tasks/decisions'
import { MAX_DECISION_TEXT } from '@/lib/tasks/limits'
import { QUESTION_TEXT } from '@/lib/tasks/stops'
import type { DecisionAnswer } from '@/lib/tasks/web'
import { cn } from '@/lib/utils'

import { ActionForm } from './action-form'
import type { ActionDone, FormAction } from './action-form'
import type { Audience } from './audience'
import { body } from './panel'

const announce = ({ notice }: ActionDone) => {
  if (notice !== undefined) {
    toast(notice)
  }
}

export const WithdrawForm = ({ id, epoch, title }: { id: string; epoch: number; title?: string }) => (
  <ActionForm
    action={withdrawDecision.bind(null, { id, epoch })}
    onSuccess={announce}
    className="space-y-2"
    confirm="The task returns to To do, without a decision."
  >
    <button
      type="submit"
      className={cn('button', title !== undefined && 'small')}
      aria-label={title === undefined ? undefined : `Withdraw the request for ${title}`}
    >
      Withdraw request
    </button>
  </ActionForm>
)

export const RetryForm = ({ id, decision, primary = false }: { id: string; decision: string; primary?: boolean }) => (
  <ActionForm action={retryDecisionDelivery.bind(null, { id, decision })} onSuccess={announce}>
    <button type="submit" className={cn('button', primary && 'primary')}>
      Try delivery again
    </button>
  </ActionForm>
)

interface ContactRecoveryNoticeProps {
  recovery: ContactRecovery
  client: string
  space: string
  channel: string
  primary?: boolean
}

export const ContactRecoveryNotice = ({ recovery, client, space, channel, primary = false }: ContactRecoveryNoticeProps) => {
  const sideLabel = recovery.side === 'team' ? 'The Team' : sideTitle(recovery.side, client)
  if (recovery.kind === 'add-to-channel') {
    const { handle } = recovery
    return (
      <div className="space-y-2">
        <p className={body}>The contact @{handle} can’t see this private channel.</p>
        <ActionForm
          action={async () => await addChannelMember({ space, channel, handle })}
          onSuccess={() => {
            toast(`@${handle} added to the channel`)
          }}
        >
          <button type="submit" className={primary ? 'button primary' : 'button small'}>
            <UserPlus />
            Add @{handle} to the channel
          </button>
        </ActionForm>
      </div>
    )
  }
  if (recovery.kind === 'ask-team-to-add') {
    return (
      <p className={body}>
        The contact @{recovery.handle} can’t see this private channel. To ask them for a decision, someone on the Team must add them.
      </p>
    )
  }
  if (recovery.kind === 'appoint-in-access') {
    return (
      <div className="space-y-2">
        <p className={body}>{sideLabel} doesn’t have a contact yet.</p>
        <Link href={accessPath(space)} className={primary ? 'button primary' : 'button small'}>
          Appoint in Access
          <ArrowRight />
        </Link>
      </div>
    )
  }
  return <p className={body}>{sideLabel} doesn’t have a contact yet. A manager can appoint one in Access.</p>
}

export const DecisionForm = ({ answer, audience }: { answer: DecisionAnswer; audience?: Audience }) => {
  const [selected, setSelected] = useState<Choice | null>(null)
  return (
    <ActionForm action={sendDecision.bind(null, answer)} onSuccess={announce} className="space-y-3">
      {(values) => (
        <>
          <fieldset className="space-y-2">
            <legend className="sr-only">Your decision</legend>
            {Object.keys(CHOICES)
              .filter(isChoice)
              .map((value) => (
                <label
                  key={value}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border bg-white px-3 py-2 text-sm',
                    'has-checked:border-primary has-checked:ring-primary has-checked:ring-1'
                  )}
                >
                  <input
                    type="radio"
                    name="choice"
                    value={value}
                    checked={selected === value}
                    required
                    onChange={() => {
                      setSelected(value)
                    }}
                    className="accent-primary size-4 shrink-0"
                  />
                  <strong className="font-medium">{CHOICES[value].option}</strong>
                </label>
              ))}
          </fieldset>
          {selected && (
            <label className="label">
              {CHOICES[selected].detail}
              <textarea
                aria-describedby={audience?.id}
                className="field"
                rows={2}
                name="detail"
                defaultValue={values.detail}
                required={selected !== 'accept'}
                maxLength={MAX_DECISION_TEXT}
              />
            </label>
          )}
          {selected && selected !== 'revise' && (
            <p className="text-muted-foreground text-xs leading-relaxed">
              For this task only. Publishing, spending and new access are excluded.
            </p>
          )}
          <div className="@container flex flex-wrap items-center justify-end gap-3">
            {audience?.line}
            <button type="submit" className="button primary min-h-10" disabled={!selected}>
              {selected === 'revise' ? 'Request changes' : 'Reply and resume'} <ArrowRight />
            </button>
          </div>
        </>
      )}
    </ActionForm>
  )
}

interface Proposal {
  version: number
  side: Side
  question: string
  consequence: string
}

type AskableSide = DecisionSide & { contact: Contact }

const isAskable = (asked: DecisionSide): asked is AskableSide => asked.contact !== null && asked.reads

interface SideSelectProps {
  sides: DecisionSide[]
  client: string
  value?: string
}

const SideSelect = ({ sides, client, value = '' }: SideSelectProps) => (
  <label className="label">
    Who decides
    <select key={value} name="side" className="field" required defaultValue={value}>
      <option value="">Choose the contact</option>
      {sides.map(({ side }) => (
        <option key={side} value={side}>
          {sideTitle(side, client)}
        </option>
      ))}
    </select>
  </label>
)

interface DecisionRequestFormProps extends RecoveryPermissions {
  action: FormAction
  space: string
  channel: string
  client: string
  sides: DecisionSide[]
  writer: string
  audience?: Audience
  previous?: Proposal
  onQuestion?: () => void
  onSuccess?: () => void
}

export const DecisionRequestForm = ({
  action,
  space,
  channel,
  client,
  sides,
  writer,
  audience,
  previous,
  canAddToChannel,
  canManageAccess,
  onQuestion,
  onSuccess,
}: DecisionRequestFormProps) => {
  const others = sides.filter(({ contact }) => contact?.handle !== writer).toReversed()
  const askable = others.filter(isAskable)
  const recoveries = others.flatMap((other) => {
    const recovery = contactRecovery(other, { canAddToChannel, canManageAccess })
    return recovery ? [recovery] : []
  })
  return (
    <div className="space-y-3">
      {recoveries.map((recovery) => (
        <ContactRecoveryNotice
          key={recovery.side}
          recovery={recovery}
          client={client}
          space={space}
          channel={channel}
          primary={askable.length === 0}
        />
      ))}
      {recoveries.length > 0 && onQuestion && (
        <button type="button" className="button" onClick={onQuestion}>
          {QUESTION_TEXT.title}
        </button>
      )}
      {askable.length > 0 && (
        <ActionForm
          action={action}
          onSuccess={(done) => {
            announce(done)
            onSuccess?.()
          }}
          className="space-y-3"
        >
          {(values) => (
            <>
              {previous && <p className={body}>Replaces version {previous.version}.</p>}
              {askable.length > 1 ? (
                <SideSelect sides={askable} client={client} value={values.side ?? previous?.side} />
              ) : (
                <>
                  <input type="hidden" name="side" value={askable[0].side} />
                  <p className={body}>
                    @{askable[0].contact.handle} decides · {sideTitle(askable[0].side, client)}
                  </p>
                </>
              )}
              <label className="label">
                Question
                <textarea
                  defaultValue={values.question ?? previous?.question}
                  name="question"
                  aria-describedby={audience?.id}
                  data-autofocus
                  className="field"
                  required
                  maxLength={MAX_DECISION_TEXT}
                />
              </label>
              <label className="label">
                What happens if they confirm?
                <textarea
                  defaultValue={values.consequence ?? previous?.consequence}
                  name="consequence"
                  aria-describedby={audience?.id}
                  required
                  className="field"
                  maxLength={MAX_DECISION_TEXT}
                />
              </label>
              <div className="@container flex flex-wrap items-center justify-end gap-2">
                {audience?.line}
                <button type="submit" className="button primary">
                  {previous ? 'Send new proposal' : 'Ask and pause the task'}
                </button>
              </div>
            </>
          )}
        </ActionForm>
      )}
    </div>
  )
}
