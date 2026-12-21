import { Paperclip, X } from 'lucide-react'
import { useId } from 'react'

import { FILES_HINT } from '@/lib/messages/attachments'

import type { SpaceDraft } from './draft'

export const AttachmentPicker = ({ draft }: { draft: SpaceDraft }) => {
  const id = useId()
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="button small focus-within:ring-primary relative cursor-pointer focus-within:ring-2">
        <Paperclip />
        Allega file
        <input
          id={id}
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
}

export const AttachedFiles = ({ draft }: { draft: SpaceDraft }) => {
  if (!draft.files.length) {
    return null
  }
  return (
    <ul className="space-y-1">
      {draft.files.map((file, index) => (
        <li className="flex items-center gap-2 text-sm" key={index}>
          <Paperclip size={14} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          {!draft.reviewing && (
            <button
              type="button"
              className="icon-btn"
              aria-label={`Rimuovi ${file.name}`}
              onClick={() => {
                draft.detach(index)
              }}
            >
              <X />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}
