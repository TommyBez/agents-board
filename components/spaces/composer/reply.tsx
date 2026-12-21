'use client'

import { UsersRound } from 'lucide-react'

import { MAX_TEXT } from '@/lib/board/limits'
import { writeReply } from '@/lib/spaces/actions'
import { spaceTitle } from '@/lib/spaces/model'
import type { Participant, SpaceIntro } from '@/lib/spaces/model'

import { recipientLabel } from '../recipient-select'
import { AttachmentPicker } from './attachments'
import { ComposerCard } from './card'
import { useSpaceDraft } from './draft'
import { RecipientField, TextField } from './fields'

interface ReplyComposerProps {
  space: SpaceIntro
  writer: string
  thread: string
  recipients: Participant[]
  reviewed: boolean
}

export const ReplyComposer = ({ space, writer, thread, recipients, reviewed }: ReplyComposerProps) => {
  const draft = useSpaceDraft([writer, space.path, thread, reviewed ? 'from-inside' : 'reply'])
  const recipient = recipients.find((person) => person.handle === draft.target)
  return (
    <ComposerCard
      label="Nuova risposta"
      title="Rispondi"
      draft={draft}
      action={async () =>
        await writeReply({
          space: space.path,
          thread,
          clientId: draft.sendId(),
          text: draft.text,
          files: draft.files,
          to: draft.target || undefined,
        })
      }
      complete
      warning={reviewed && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Risposta condivisa con {space.name}.</p>}
      review={reviewed ? { to: recipient ? `A ${recipientLabel(recipient, space.name)}` : 'Ai partecipanti al thread' } : undefined}
      audience={{ icon: UsersRound, text: `Chi legge · ${space.name} e il team` }}
      send={`Invia in ${spaceTitle(space)}`}
    >
      <RecipientField draft={draft} label="Menziona" empty="Nessuna menzione" recipients={recipients} client={space.name} />
      <TextField draft={draft} label="Risposta" rows={3} maxLength={MAX_TEXT} />
      <AttachmentPicker draft={draft} />
    </ComposerCard>
  )
}
