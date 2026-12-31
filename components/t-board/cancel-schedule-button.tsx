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
        title="Cancel send"
        aria-label="Cancel send"
        aria-haspopup="dialog"
        onClick={dialog.handleShow}
      >
        <Trash2 />
      </button>
      {dialog.key > 0 && (
        <ConfirmDialog
          key={dialog.key}
          open={dialog.open}
          title="Cancel sending?"
          confirm="Cancel send"
          cancel="Back"
          action={async () => await cancelScheduledMessage({ space, id })}
          onSuccess={() => {
            toast('Send canceled')
          }}
          onClose={dialog.handleClose}
        >
          The message scheduled for {fullDate(next)} in #{channel} will be deleted
          {repeats ? ' along with all future repeats' : ''}.
        </ConfirmDialog>
      )}
    </>
  )
}
