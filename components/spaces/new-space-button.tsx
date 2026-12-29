'use client'

import { Plus } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

import { SpaceDraftForm } from './space-draft-form'

interface NewSpaceButtonProps {
  defaultOpen?: boolean
  iconOnly?: boolean
  className?: string
}

export const NewSpaceButton = ({ defaultOpen = false, iconOnly = false, className }: NewSpaceButtonProps) => {
  const [open, setOpen] = useState(defaultOpen)
  const close = () => {
    setOpen(false)
  }
  return (
    <>
      <button
        type="button"
        className={cn(iconOnly ? 'icon-btn size-7' : 'button small', className)}
        aria-label={iconOnly ? 'Nuovo spazio' : undefined}
        title={iconOnly ? 'Nuovo spazio' : undefined}
        onClick={() => {
          setOpen(true)
        }}
      >
        <Plus aria-hidden />
        {!iconOnly && 'Nuovo spazio'}
      </button>
      <Modal open={open} title="Nuovo spazio" onClose={close}>
        <div className="scroll-pane p-5">
          <SpaceDraftForm focused />
        </div>
      </Modal>
    </>
  )
}
