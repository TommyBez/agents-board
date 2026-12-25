'use client'

import { toast } from '@ui-sdk/react/toast'
import { Trash2 } from 'lucide-react'

import { ConfirmDialog, DialogButton } from '@/components/ui/dialog'
import { cancelScheduledMessage } from '@/lib/messages/actions'

import { useDates } from './dates'

interface CancelScheduleButtonProps {
  id: string
  next: string
  channel: string
  repeats: boolean
}

export const CancelScheduleButton = ({ id, next, channel, repeats }: CancelScheduleButtonProps) => {
  const { fullDate } = useDates()
  return (
    <DialogButton
      icon={Trash2}
      title="Annulla invio"
      dialog={
        <ConfirmDialog
          title="Annullare l’invio?"
          confirm="Annulla invio"
          cancel="Indietro"
          action={async () => await cancelScheduledMessage(id)}
          onSuccess={() => {
            toast('Invio annullato')
          }}
        >
          Il messaggio previsto per il {fullDate(next)} in #{channel} verrà eliminato
          {repeats ? ' insieme a tutte le ripetizioni future' : ''}.
        </ConfirmDialog>
      }
    />
  )
}
