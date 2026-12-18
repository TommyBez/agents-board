'use client'

import { Toast, ToastAction, ToastClose, ToastDescription, ToastRegion, ToastTitle } from '@ui-sdk/react/toast'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

export function Notifications() {
  return (
    <ToastRegion
      align="center"
      side="top"
      maxVisible={2}
      className={cn(
        'pointer-events-none fixed top-3 left-1/2 z-[100] flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2',
        'flex-col items-center gap-1.5 sm:max-w-[410px] [&_ol]:space-y-2',
      )}
    >
      {() => (
        <Toast
          className={cn(
            'pointer-events-none flex max-w-full items-center gap-2 rounded-xl bg-foreground',
            'py-2 pr-2 pl-4 text-sm text-white shadow-lg',
          )}
        >
          <div className="min-w-0 flex-1">
            <ToastTitle className="font-medium" />
            <ToastDescription className="text-white/75" />
          </div>
          <ToastAction className="pointer-events-auto rounded px-2 py-1 font-semibold text-[#c5f58b] hover:bg-white/10 empty:hidden" />
          <ToastClose
            className="pointer-events-auto grid size-7 place-items-center rounded text-white/75 hover:bg-white/10"
            aria-label="Chiudi notifica"
          >
            <X size={15} />
          </ToastClose>
        </Toast>
      )}
    </ToastRegion>
  )
}
