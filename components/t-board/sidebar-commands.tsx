'use client'

import { useShortcut, useShortcutHint } from '@ui-sdk/react/shortcuts'
import { Search } from 'lucide-react'

import { cn } from '@/lib/utils'

import { useSearch } from './search'

export const SidebarCommands = () => {
  const { search, create, dialogs } = useSearch()
  const hint = useShortcutHint('mod+k')
  useShortcut('mod+k', search, { description: 'Cerca in T-Board' })
  useShortcut('mod+shift+enter', create, { description: 'Crea un task' })
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-keyshortcuts={hint.ariaKeyshortcuts}
        onClick={search}
        className={cn(
          'border-sidebar-border bg-card text-muted-foreground mb-4 flex h-9 w-full items-center gap-2 rounded-lg border px-2.5 text-sm',
          'hover:border-input hover:text-foreground shadow-[0_1px_2px_#10255308]'
        )}
      >
        <Search size={16} />
        <span>Cerca</span>
        <kbd className="kbd ml-auto" aria-hidden>
          {hint.text}
        </kbd>
      </button>
      {dialogs}
    </>
  )
}
