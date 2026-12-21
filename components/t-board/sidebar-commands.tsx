'use client'

import { useShortcut, useShortcutHint } from '@ui-sdk/react/shortcuts'
import { Search as SearchIcon } from 'lucide-react'
import { useParams } from 'next/navigation'
import { Suspense } from 'react'
import type { ComponentProps } from 'react'

import { HOME_CHANNEL } from '@/lib/channels/policy'
import type { Directory, WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'

import { PeopleButton } from './people-dialog'
import { useSearch } from './search'

const useChannel = () => useParams<{ channel?: string }>().channel ?? HOME_CHANNEL

interface CommandsProps {
  actors: Promise<WorkspaceActor[]>
  directory: Promise<Directory>
}

export const SidebarCommands = (props: CommandsProps) => (
  <Suspense fallback={<SearchTrigger />}>
    <Commands {...props} />
  </Suspense>
)

const Commands = ({ actors, directory }: CommandsProps) => {
  const { search, create, dialogs } = useSearch({ scope: '', channel: useChannel(), actors, directory })
  const hint = useShortcutHint('mod+k')
  useShortcut('mod+k', search, { description: 'Cerca in T-Board' })
  useShortcut('mod+shift+enter', create, { description: 'Crea un task' })
  return (
    <>
      <SearchTrigger hint={hint} onClick={search} />
      {dialogs}
    </>
  )
}

interface SearchTriggerProps {
  hint?: { text: string; ariaKeyshortcuts: string }
  onClick?: () => void
}

const SearchTrigger = ({ hint, onClick }: SearchTriggerProps) => (
  <button
    type="button"
    aria-haspopup="dialog"
    aria-keyshortcuts={hint?.ariaKeyshortcuts}
    onClick={onClick}
    className={cn(
      'border-sidebar-border bg-card text-muted-foreground mb-4 flex h-9 w-full items-center gap-2 rounded-lg border px-2.5 text-sm',
      'hover:border-input hover:text-foreground shadow-[0_1px_2px_#10255308]'
    )}
  >
    <SearchIcon size={16} />
    <span>Cerca</span>
    {hint && (
      <kbd className="kbd ml-auto" aria-hidden>
        {hint.text}
      </kbd>
    )}
  </button>
)

type SidebarPeopleProps = Omit<ComponentProps<typeof PeopleButton>, 'channel'>

export const SidebarPeopleButton = (props: SidebarPeopleProps) => (
  <Suspense fallback={<span className={props.className}>{props.children}</span>}>
    <ChannelPeopleButton {...props} />
  </Suspense>
)

const ChannelPeopleButton = (props: SidebarPeopleProps) => <PeopleButton {...props} channel={useChannel()} />
