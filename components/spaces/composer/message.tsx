'use client'

import { UsersRound } from 'lucide-react'

import { MAX_TEXT } from '@/lib/board/limits'
import { writeMessage } from '@/lib/spaces/actions'
import { spaceTitle } from '@/lib/spaces/model'
import type { Participant, SpaceIntro } from '@/lib/spaces/model'

import { AttachmentPicker } from './attachments'
import { ComposerCard } from './card'
import { useSpaceDraft } from './draft'
import { RecipientField, TextField } from './fields'

export interface NewRequestProps {
  space: SpaceIntro
  writer: string
  to?: string
  recipients: Participant[]
  suggestion?: string
  close: string
}

export const MessageComposer = ({ space, writer, to, recipients, suggestion, close }: NewRequestProps) => {
  const draft = useSpaceDraft([writer, space.path, 'post'], { to, suggestion })
  return (
    <ComposerCard
      label="Nuova richiesta"
      title="Scrivi un messaggio"
      close={close}
      draft={draft}
      action={async () =>
        await writeMessage({ space: space.path, clientId: draft.sendId(), text: draft.text, files: draft.files, to: draft.target })
      }
      complete={recipients.some((person) => person.handle === draft.target)}
      audience={{ icon: UsersRound, text: `Chi legge · ${space.name} e il team` }}
      send={`Invia in ${spaceTitle(space)}`}
    >
      <RecipientField
        draft={draft}
        label="Destinatario"
        empty="Scegli una persona o un agente"
        recipients={recipients}
        client={space.name}
        required
      />
      <TextField draft={draft} label="Messaggio" maxLength={MAX_TEXT} />
      <AttachmentPicker draft={draft} />
    </ComposerCard>
  )
}
