'use client'

import { toast } from '@ui-sdk/react/toast'
import { Trash2 } from 'lucide-react'

import { ConfirmDialog, useDialog } from '@/components/ui/dialog'
import { cancelScheduledMessage } from '@/lib/messages/actions'

import { useDates } from './dates'
import { useSpace } from './use-space'

interface CancelScheduleButtonProps {
  id: string
  next: string
  channel: string
  repeats: boolean
}

export const CancelScheduleButton = ({ id, next, channel, repeats }: CancelScheduleButtonProps) => {
  const space = useSpace()
  const dialog = useDialog()
  const { fullDate } = useDates()
  return (
    <>
      <button
        className="icon-btn"
        type="button"
        title="Annulla invio"
        aria-label="Annulla invio"
        aria-haspopup="dialog"
        onClick={dialog.handleShow}
      >
        <Trash2 />
      </button>
      {dialog.key > 0 && (
        <ConfirmDialog
          key={dialog.key}
          open={dialog.open}
          title="Annullare l’invio?"
          confirm="Annulla invio"
          cancel="Indietro"
          action={async () => await cancelScheduledMessage({ space, id })}
          onSuccess={() => {
            toast('Invio annullato')
          }}
          onClose={dialog.handleClose}
        >
          Il messaggio previsto per il {fullDate(next)} in #{channel} verrà eliminato
          {repeats ? ' insieme a tutte le ripetizioni future' : ''}.
        </ConfirmDialog>
      )}
    </>
  )
}
