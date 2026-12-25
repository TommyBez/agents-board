import { Paperclip, X } from 'lucide-react'
import type { ComponentProps } from 'react'

import { Button } from '@/components/ui/button'
import { TextArea } from '@/components/ui/text-area'
import { FILES_HINT } from '@/lib/messages/attachments'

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

export const AttachmentPicker = ({ draft }: { draft: SpaceDraft }) => (
  <div className="flex flex-wrap items-center gap-2">
    <label className="button small focus-within:ring-primary relative cursor-pointer focus-within:ring-2">
      <Paperclip />
      Allega file
      <input
        type="file"
        multiple
        className="sr-only"
        onChange={(event) => {
          draft.attach([...(event.currentTarget.files ?? [])])
          event.currentTarget.value = ''
        }}
      />
    </label>
    <span className="text-muted-foreground text-xs">{FILES_HINT}</span>
  </div>
)

export const AttachedFiles = ({ draft }: { draft: SpaceDraft }) =>
  draft.files.length > 0 && (
    <ul className="space-y-1">
      {draft.files.map((file, index) => (
        <li className="flex items-center gap-2 text-sm" key={index}>
          <Paperclip size={14} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          {!draft.reviewing && (
            <Button
              icon={X}
              aria-label={`Rimuovi ${file.name}`}
              onClick={() => {
                draft.detach(index)
              }}
            />
          )}
        </li>
      ))}
    </ul>
  )
