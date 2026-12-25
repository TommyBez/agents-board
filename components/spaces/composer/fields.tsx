import type { ComponentProps } from 'react'

import { TextArea } from '@/components/ui/text-area'

import { RecipientSelect } from '../recipient-select'
import type { SpaceDraft } from './draft'

export const DraftNotice = ({ draft }: { draft: SpaceDraft }) =>
  draft.notice && (
    <p aria-live="polite" aria-atomic="true" className="text-muted-foreground text-xs leading-relaxed">
      {draft.notice}
    </p>
  )

export const RecipientField = ({ draft, people, ...field }: { draft: SpaceDraft } & ComponentProps<typeof RecipientSelect>) => {
  const recipient = people.find((person) => person.handle === draft.target)
  return (
    <>
      <RecipientSelect
        {...field}
        people={people}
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

export const TextField = ({ draft, ...field }: { draft: SpaceDraft } & ComponentProps<typeof TextArea>) => (
  <TextArea className="field min-h-24 resize-y p-3 text-[15px] leading-relaxed" required rows={4} {...draft.field('text')} {...field} />
)
