'use client'

import { LockKeyhole, Paperclip, UsersRound } from 'lucide-react'
import type { ComponentProps } from 'react'

import { TextArea } from '@/components/ui/text-area'
import { MAX_TEXT } from '@/lib/board/limits'
import { FILES_HINT } from '@/lib/messages/attachments'
import { writeAssignment, writeInternally, writeMessage, writeReply } from '@/lib/spaces/actions'
import { assignmentRoom, MAX_ASSIGNMENT_INPUT } from '@/lib/spaces/expected-result'
import { spaceTitle } from '@/lib/spaces/model'
import type { Participant, Space } from '@/lib/spaces/model'
import type { WriteMode } from '@/lib/spaces/routes'
import { MAX_PROJECT } from '@/lib/tasks/labels'
import { cn } from '@/lib/utils'

import { recipientLabel, RecipientSelect } from '../recipient-select'
import { ComposerCard } from './card'
import { useSpaceDraft } from './draft'
import type { SpaceDraft } from './draft'

const DraftNotice = ({ draft }: { draft: SpaceDraft }) =>
  draft.notice && (
    <p aria-live="polite" aria-atomic="true" className="text-muted-foreground text-xs leading-relaxed">
      {draft.notice}
    </p>
  )

const RecipientField = ({ draft, people, ...field }: { draft: SpaceDraft } & ComponentProps<typeof RecipientSelect>) => {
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

const TextField = ({ draft, ...field }: { draft: SpaceDraft } & ComponentProps<typeof TextArea>) => (
  <TextArea className="field min-h-24 resize-y p-3 text-[15px] leading-relaxed" required rows={4} {...draft.field('text')} {...field} />
)

const AttachmentPicker = ({ draft }: { draft: SpaceDraft }) => (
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
  space: Space
  writer: string
  mode: WriteMode
  to?: string
  recipients: Participant[]
  suggestion?: string
  close: string
}

export const RequestComposer = ({ space, writer, mode, to, recipients, suggestion, close }: RequestComposerProps) => {
  const draft = useSpaceDraft([writer, space.path, mode], { to, suggestion })
  const { text, expected, project, due } = draft
  const assigning = mode === 'assign'
  const recipient = recipients.find((person) => person.handle === draft.target)
  const remaining = assignmentRoom(text, expected)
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
      action={async (message) => await (assigning ? writeAssignment : writeMessage)({ space: space.path, ...message })}
      complete={recipient !== undefined && (!assigning || (expected.trim() !== '' && remaining >= 0))}
      review={assigning ? { to: recipient ? `A ${recipientLabel(recipient, space.name)}` : '', details } : undefined}
      audience={{ icon: UsersRound, text: `Chi legge · ${space.name} e il team` }}
      send={`${assigning ? 'Affida' : 'Invia'} in ${spaceTitle(space)}`}
    >
      <RecipientField
        draft={draft}
        label="Destinatario"
        empty="Scegli una persona o un agente"
        people={recipients}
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

interface ReplyComposerProps {
  space: Space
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
      action={async ({ to, ...message }) => await writeReply({ space: space.path, thread, ...message, to: to || undefined })}
      complete
      warning={reviewed && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Risposta condivisa con {space.name}.</p>}
      review={reviewed ? { to: recipient ? `A ${recipientLabel(recipient, space.name)}` : 'Ai partecipanti al thread' } : undefined}
      audience={{ icon: UsersRound, text: `Chi legge · ${space.name} e il team` }}
      send={`Invia in ${spaceTitle(space)}`}
    >
      <RecipientField draft={draft} label="Menziona" empty="Nessuna menzione" people={recipients} client={space.name} />
      <TextField draft={draft} label="Risposta" rows={3} maxLength={MAX_TEXT} />
      <AttachmentPicker draft={draft} />
    </ComposerCard>
  )
}

interface InternalComposerProps {
  space: string
  writer: string
  thread: string
  channels: { path: string; isPrivate: boolean }[]
}

export const InternalComposer = ({ space, writer, thread, channels }: InternalComposerProps) => {
  const draft = useSpaceDraft([writer, space, thread, 'internal'])
  const channel = channels.find(({ path }) => path === draft.target)
  const audience = channel ? `Solo Interno · #${channel.path}` : 'Solo Interno'
  return (
    <ComposerCard
      label="Discussione interna"
      title="Discuti in Interno"
      draft={draft}
      action={async ({ clientId, text, to }) => await writeInternally({ space, thread, clientId, text, channel: to })}
      complete={Boolean(channel)}
      warning={<p className="bg-sidebar rounded-lg p-3 text-sm">Solo per il team. Testo e file del cliente restano separati.</p>}
      review={{ to: audience }}
      audience={{ icon: LockKeyhole, text: audience }}
      send="Invia in Interno"
    >
      <label className="label">
        Dove scrivi
        <select
          className="field min-h-11"
          required
          value={draft.target}
          onChange={(event) => {
            draft.select(event.target.value, channel ? `#${channel.path}` : 'nessun canale')
          }}
        >
          <option value="">Scegli un canale interno</option>
          {channels.map(({ path, isPrivate }) => (
            <option key={path} value={path}>
              #{path} · {isPrivate ? 'Privato' : 'Tutto il team'}
            </option>
          ))}
        </select>
      </label>
      <DraftNotice draft={draft} />
      <TextField draft={draft} label="Messaggio" maxLength={MAX_TEXT} />
    </ComposerCard>
  )
}
