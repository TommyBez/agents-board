'use client'

import { LockKeyhole } from 'lucide-react'

import { MAX_TEXT } from '@/lib/board/limits'
import { writeInternally } from '@/lib/spaces/actions'
import type { ChannelSummary } from '@/lib/types'

import { ComposerCard } from './card'
import { useSpaceDraft } from './draft'
import { DraftNotice, TextField } from './fields'

interface InternalComposerProps {
  space: string
  writer: string
  thread: string
  channels: ChannelSummary[]
}

export const InternalComposer = ({ space, writer, thread, channels }: InternalComposerProps) => {
  const draft = useSpaceDraft([writer, space, thread, 'internal'])
  const channel = channels.find(({ name }) => name === draft.target)
  const audience = channel ? `Solo Interno · #${channel.name}` : 'Solo Interno'
  return (
    <ComposerCard
      label="Discussione interna"
      title="Discuti in Interno"
      draft={draft}
      action={async () => await writeInternally({ space, thread, clientId: draft.sendId(), text: draft.text, channel: draft.target })}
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
            draft.select(event.target.value, channel ? `#${channel.name}` : 'nessun canale')
          }}
        >
          <option value="">Scegli un canale interno</option>
          {channels.map(({ name, isPrivate }) => (
            <option key={name} value={name}>
              #{name} · {isPrivate ? 'Privato' : 'Tutto il team'}
            </option>
          ))}
        </select>
      </label>
      <DraftNotice draft={draft} />
      <TextField draft={draft} label="Messaggio" maxLength={MAX_TEXT} />
    </ComposerCard>
  )
}
