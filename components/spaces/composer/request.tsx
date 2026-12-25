'use client'

import { UsersRound } from 'lucide-react'

import { TextArea } from '@/components/ui/text-area'
import { MAX_TEXT } from '@/lib/board/limits'
import { writeAssignment, writeMessage } from '@/lib/spaces/actions'
import { assignmentRoom, MAX_ASSIGNMENT_INPUT } from '@/lib/spaces/expected-result'
import { spaceTitle } from '@/lib/spaces/model'
import type { Participant, SpaceIntro } from '@/lib/spaces/model'
import type { WriteMode } from '@/lib/spaces/routes'
import { MAX_PROJECT } from '@/lib/tasks/labels'
import { cn } from '@/lib/utils'

import { recipientLabel } from '../recipient-select'
import { AttachmentPicker } from './attachments'
import { ComposerCard } from './card'
import { useSpaceDraft } from './draft'
import type { SpaceDraft } from './draft'
import { RecipientField, TextField } from './fields'

const AssignmentFields = ({ draft, remaining }: { draft: SpaceDraft; remaining: number }) => (
  <>
    <TextField draft={draft} label="Obiettivo" maxLength={MAX_ASSIGNMENT_INPUT} placeholder="Che cosa serve?" />
    <TextArea
      label="Risultato atteso"
      rows={2}
      maxLength={MAX_ASSIGNMENT_INPUT}
      required
      placeholder="Tre correzioni motivate"
      {...draft.field('expected')}
    />
    {remaining < 100 && (
      <p aria-live="polite" aria-atomic="true" className={cn('text-xs', remaining < 0 ? 'text-destructive' : 'text-muted-foreground')}>
        {remaining < 0 ? `Accorcia il testo di ${-remaining} caratteri.` : `${remaining} caratteri rimasti.`}
      </p>
    )}
    <details className="text-sm">
      <summary className="text-primary font-medium">Progetto e scadenza</summary>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="label">
          Progetto
          <input className="field" maxLength={MAX_PROJECT} {...draft.field('project')} />
        </label>
        <label className="label">
          Scadenza
          <input className="field" type="date" {...draft.field('due')} />
        </label>
      </div>
    </details>
  </>
)

interface RequestComposerProps {
  space: SpaceIntro
  writer: string
  mode: WriteMode
  to?: string
  recipients: Participant[]
  suggestion?: string
  close: string
}

export const RequestComposer = ({ space, writer, mode, to, recipients, suggestion, close }: RequestComposerProps) => {
  const draft = useSpaceDraft([writer, space.path, mode], { to, suggestion })
  const { text, files, expected, project, due } = draft
  const assigning = mode === 'assign'
  const recipient = recipients.find((person) => person.handle === draft.target)
  const remaining = assignmentRoom(text, expected)
  const message = () => ({ space: space.path, clientId: draft.sendId(), text, files, to: draft.target })
  const details = (
    <>
      <p>
        <strong>Risultato atteso</strong> · {expected}
      </p>
      {project && <p>Progetto · {project}</p>}
      {due && <p>Scadenza · {due}</p>}
    </>
  )
  return (
    <ComposerCard
      label="Nuova richiesta"
      title={assigning ? 'Affida un incarico' : 'Scrivi un messaggio'}
      close={close}
      draft={draft}
      action={async () => await (assigning ? writeAssignment({ ...message(), expected, project, due }) : writeMessage(message()))}
      complete={recipient !== undefined && (!assigning || (expected.trim() !== '' && remaining >= 0))}
      review={assigning ? { to: recipient ? `A ${recipientLabel(recipient, space.name)}` : '', details } : undefined}
      audience={{ icon: UsersRound, text: `Chi legge · ${space.name} e il team` }}
      send={`${assigning ? 'Affida' : 'Invia'} in ${spaceTitle(space)}`}
    >
      <RecipientField
        draft={draft}
        label="Destinatario"
        empty="Scegli una persona o un agente"
        recipients={recipients}
        client={space.name}
        required
      />
      {assigning ? (
        <AssignmentFields draft={draft} remaining={remaining} />
      ) : (
        <TextField draft={draft} label="Messaggio" maxLength={MAX_TEXT} />
      )}
      <AttachmentPicker draft={draft} />
    </ComposerCard>
  )
}
