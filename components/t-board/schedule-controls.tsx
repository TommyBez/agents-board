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
        title="Edit scheduled message"
        aria-label="Edit scheduled message"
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
        title="Send now"
        aria-label="Send now"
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
          title={now ? `Send now in #${channel}?` : `Edit scheduled message in #${channel}`}
          open={dialog.open}
          onClose={dialog.handleClose}
          submit={now ? 'Send now' : 'Save'}
          action={async (form) => {
            if (now) {
              return await updateScheduledMessage(space, id, next, { now: true })
            }
            const date = form.get('at')
            const every = form.get('every')
            if (typeof date !== 'string' || !date) {
              return { ok: false, error: 'Choose a date and time.' }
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
            toast(now ? 'Message sent' : 'Scheduled message updated')
          }}
        >
          {now ? (
            <>
              <p className="wrap-anywhere whitespace-pre-wrap">{text}</p>
              {everyMs !== null && <p>Future repeats will be canceled.</p>}
            </>
          ) : (
            <>
              <label className="label">
                Message
                <textarea name="text" className="field min-h-32" required maxLength={MAX_TEXT} defaultValue={text} />
              </label>
              <label className="label">
                Send date and time
                <input name="at" className="field" type="datetime-local" required defaultValue={localInput(new Date(next))} />
              </label>
              <label className="label">
                Repeat
                <select name="every" className="field" defaultValue={custom ? 'keep' : (repeat ?? '')}>
                  <option value="">Once</option>
                  {custom && <option value="keep">Keep current interval</option>}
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
