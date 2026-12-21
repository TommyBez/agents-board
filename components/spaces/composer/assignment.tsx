'use client'

import { UsersRound } from 'lucide-react'

import { writeAssignment } from '@/lib/spaces/actions'
import { assignmentRoom, MAX_ASSIGNMENT_INPUT } from '@/lib/spaces/expected-result'
import { spaceTitle } from '@/lib/spaces/model'
import { MAX_PROJECT } from '@/lib/tasks/labels'
import { cn } from '@/lib/utils'

import { recipientLabel } from '../recipient-select'
import { AttachmentPicker } from './attachments'
import { ComposerCard } from './card'
import { useSpaceDraft } from './draft'
import { RecipientField, TextField } from './fields'
import type { NewRequestProps } from './message'

export const AssignmentComposer = ({ space, writer, to, recipients, suggestion, close }: NewRequestProps) => {
  const draft = useSpaceDraft([writer, space.path, 'assign'], { to, suggestion })
  const { text, files, expected, project, due, change } = draft
  const recipient = recipients.find((person) => person.handle === draft.target)
  const remaining = assignmentRoom(text, expected)
  return (
    <ComposerCard
      label="Nuova richiesta"
      title="Affida un incarico"
      close={close}
      draft={draft}
      action={async () =>
        await writeAssignment({ space: space.path, clientId: draft.sendId(), text, files, expected, project, due, to: draft.target })
      }
      complete={Boolean(recipient && expected.trim()) && remaining >= 0}
      review={{
        to: recipient ? `A ${recipientLabel(recipient, space.name)}` : '',
        details: (
          <>
            <p>
              <strong>Risultato atteso</strong> · {expected}
            </p>
            {project && <p>Progetto · {project}</p>}
            {due && <p>Scadenza · {due}</p>}
          </>
        ),
      }}
      audience={{ icon: UsersRound, text: `Chi legge · ${space.name} e il team` }}
      send={`Affida in ${spaceTitle(space)}`}
    >
      <RecipientField
        draft={draft}
        label="Destinatario"
        empty="Scegli una persona o un agente"
        recipients={recipients}
        client={space.name}
        required
      />
      <TextField draft={draft} label="Obiettivo" maxLength={MAX_ASSIGNMENT_INPUT} placeholder="Che cosa serve?" />
      <label className="label">
        Risultato atteso
        <textarea
          className="field"
          rows={2}
          maxLength={MAX_ASSIGNMENT_INPUT}
          required
          value={expected}
          onChange={(event) => {
            change({ expected: event.target.value })
          }}
          placeholder="Tre correzioni motivate"
        />
      </label>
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
            <input
              className="field"
              maxLength={MAX_PROJECT}
              value={project}
              onChange={(event) => {
                change({ project: event.target.value })
              }}
            />
          </label>
          <label className="label">
            Scadenza
            <input
              className="field"
              type="date"
              value={due}
              onChange={(event) => {
                change({ due: event.target.value })
              }}
            />
          </label>
        </div>
      </details>
      <AttachmentPicker draft={draft} />
    </ComposerCard>
  )
}
