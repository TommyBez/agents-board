'use client'

import { toast } from '@ui-sdk/react/toast'
import { Trash2 } from 'lucide-react'

import { IconButton } from '@/components/ui/button'
import { ConfirmDialog, useDialog } from '@/components/ui/dialog'
import { cancelScheduledMessage } from '@/lib/messages/actions'

import { useDates } from './dates'

interface CancelScheduleButtonProps {
  id: string
  next: string
  channel: string
  repeats: boolean
}

export const CancelScheduleButton = ({ id, next, channel, repeats }: CancelScheduleButtonProps) => {
  const dialog = useDialog()
  const { fullDate } = useDates()
  return (
    <>
      <IconButton icon={Trash2} title="Annulla invio" aria-haspopup="dialog" onClick={dialog.handleShow} />
      {dialog.key > 0 && (
        <ConfirmDialog
          key={dialog.key}
          open={dialog.open}
          title="Annullare l’invio?"
          confirm="Annulla invio"
          cancel="Indietro"
          action={async () => await cancelScheduledMessage(id)}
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
