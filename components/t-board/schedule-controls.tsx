'use client'

import { toast } from '@ui-sdk/react/toast'
import { Pencil, Send } from 'lucide-react'
import { useState } from 'react'

import { FormDialog, useDialog } from '@/components/ui/dialog'
import { MAX_TEXT } from '@/lib/board/limits'
import { updateScheduledMessage } from '@/lib/messages/actions'
import { REPEATS } from '@/lib/messages/repeats'
import type { Schedule } from '@/lib/messages/schedules'

import { localInput } from './format'
import { useSpace } from './use-space'

export const ScheduleControls = ({ schedule }: { schedule: Schedule }) => {
  const space = useSpace()
  const dialog = useDialog()
  const [now, setNow] = useState(false)
  const { id, next, channel, everyMs, text, files } = schedule
  const repeat = REPEATS.find((item) => item.ms === everyMs)?.every
  const custom = everyMs !== null && repeat === undefined
  return (
    <>
      <button
        type="button"
        className="icon-btn"
        title="Modifica invio"
        aria-label="Modifica invio"
        onClick={() => {
          setNow(false)
          dialog.handleShow()
        }}
      >
        <Pencil />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Invia ora"
        aria-label="Invia ora"
        onClick={() => {
          setNow(true)
          dialog.handleShow()
        }}
      >
        <Send />
      </button>
      {dialog.open && (
        <FormDialog
          key={dialog.key}
          title={now ? `Inviare ora in #${channel}?` : `Modifica invio in #${channel}`}
          open={dialog.open}
          onClose={dialog.handleClose}
          submit={now ? 'Invia ora' : 'Salva'}
          action={async (form) => {
            if (now) {
              return await updateScheduledMessage(space, id, next, { now: true })
            }
            const date = form.get('at')
            const every = form.get('every')
            if (typeof date !== 'string' || !date) {
              return { ok: false, error: 'Scegli una data e un’ora.' }
            }
            const at = date === localInput(new Date(next)) ? next : new Date(date).toISOString()
            return await updateScheduledMessage(space, id, next, {
              now: false,
              text: form.get('text'),
              at,
              every: every === '' ? undefined : every,
            })
          }}
          onSuccess={() => {
            toast(now ? 'Messaggio inviato' : 'Invio aggiornato')
          }}
        >
          {now ? (
            <>
              <p className="wrap-anywhere whitespace-pre-wrap">{text}</p>
              {everyMs !== null && <p>Le ripetizioni future verranno annullate.</p>}
            </>
          ) : (
            <>
              <label className="label">
                Messaggio
                <textarea name="text" className="field min-h-32" required maxLength={MAX_TEXT} defaultValue={text} />
              </label>
              <label className="label">
                Data e ora dell’invio
                <input name="at" className="field" type="datetime-local" required defaultValue={localInput(new Date(next))} />
              </label>
              <label className="label">
                Ripetizione
                <select name="every" className="field" defaultValue={custom ? 'keep' : (repeat ?? '')}>
                  <option value="">Una volta</option>
                  {custom && <option value="keep">Mantieni intervallo attuale</option>}
                  {REPEATS.map((item) => (
                    <option key={item.every} value={item.every}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {files.length > 0 && <p className="subtle wrap-anywhere">{files.join(', ')}</p>}
        </FormDialog>
      )}
    </>
  )
}
