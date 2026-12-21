import type { ComponentProps } from 'react'

import type { Participant } from '@/lib/spaces/model'

import { RecipientSelect } from '../recipient-select'
import type { SpaceDraft } from './draft'

export const DraftNotice = ({ draft }: { draft: SpaceDraft }) =>
  draft.notice && (
    <p aria-live="polite" aria-atomic="true" className="text-muted-foreground text-xs leading-relaxed">
      {draft.notice}
    </p>
  )

interface RecipientFieldProps {
  draft: SpaceDraft
  label: string
  empty: string
  recipients: Participant[]
  client: string
  required?: boolean
}

export const RecipientField = ({ draft, recipients, ...field }: RecipientFieldProps) => {
  const recipient = recipients.find((person) => person.handle === draft.target)
  return (
    <>
      <RecipientSelect
        {...field}
        people={recipients}
        hint={recipient?.purpose}
        value={draft.target}
        onChange={(event) => {
          draft.select(event.target.value, recipient?.name ?? 'nessuna menzione')
        }}
      />
      <DraftNotice draft={draft} />
    </>
  )
}

export const TextField = ({ draft, label, ...field }: { draft: SpaceDraft; label: string } & ComponentProps<'textarea'>) => (
  <label className="label">
    {label}
    <textarea
      className="field min-h-24 resize-y p-3 text-[15px] leading-relaxed"
      required
      rows={4}
      value={draft.text}
      onChange={(event) => {
        draft.change({ text: event.target.value })
      }}
      {...field}
    />
  </label>
)
