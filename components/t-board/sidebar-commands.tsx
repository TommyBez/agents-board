'use client'

import { useShortcut, useShortcutHint } from '@ui-sdk/react/shortcuts'
import { Search as SearchIcon } from 'lucide-react'
import { useParams } from 'next/navigation'
import { Suspense, use } from 'react'
import type { ComponentProps } from 'react'
import { createPortal } from 'react-dom'

import { HOME_CHANNEL } from '@/lib/channels/policy'
import type { Directory, WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'

import { PeopleButton } from './people-dialog'
import { useSearch } from './search'
import { closeNavigation } from './sidebar-nav'

const useChannel = () => useParams<{ channel?: string }>().channel ?? HOME_CHANNEL

interface CommandsProps {
  actors: Promise<WorkspaceActor[]>
  directory: Promise<Directory>
  readOnly: Promise<boolean>
}

export const SidebarCommands = (props: CommandsProps) => (
  <Suspense fallback={<SearchTrigger />}>
    <Commands {...props} />
  </Suspense>
)

const Commands = ({ actors, directory, readOnly }: CommandsProps) => {
  const { search, create, dialogs } = useSearch({ scope: '', channel: useChannel(), actors, directory, readOnly })
  const hint = useShortcutHint('mod+k')
  const openSearch = () => {
    closeNavigation()
    search()
  }
  useShortcut('mod+k', openSearch, { description: 'Search T-Board' })
  return (
    <>
      <SearchTrigger hint={hint} onClick={openSearch} />
      <Suspense fallback={null}>
        <TaskShortcut readOnly={readOnly} onCreate={create} />
      </Suspense>
      {dialogs && createPortal(dialogs, document.body)}
    </>
  )
}

const TaskShortcut = ({ readOnly, onCreate }: { readOnly: Promise<boolean>; onCreate: () => void }) => {
  useShortcut(use(readOnly) ? null : 'mod+shift+enter', onCreate, { description: 'Create a task' })
  return null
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
    <span>Search</span>
    {hint && (
      <kbd className="kbd ml-auto" aria-hidden>
        {hint.text}
      </kbd>
    )}
  </button>
)

type SidebarPeopleProps = Omit<ComponentProps<typeof PeopleButton>, 'channel' | 'readOnly'> & { readOnly: Promise<boolean> }

export const SidebarPeopleButton = (props: SidebarPeopleProps) => (
  <Suspense fallback={<span className={props.className}>{props.children}</span>}>
    <ChannelPeopleButton {...props} />
  </Suspense>
)

const ChannelPeopleButton = ({ readOnly, ...props }: SidebarPeopleProps) => (
  <PeopleButton {...props} channel={useChannel()} readOnly={use(readOnly)} />
)
