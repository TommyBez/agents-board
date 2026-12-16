'use client'

import { createContext, use } from 'react'
import { Menu as MenuIcon } from 'lucide-react'
import type { WorkspaceActor } from '@/lib/types'

export interface TaskSeed {
  channel?: string
  project?: string
  assignee?: string
}

export type PeopleScope = 'agents' | 'people' | 'channel'

export interface OverlayOpeners {
  search: (inChannel?: boolean) => void
  showPeople: (scope: PeopleScope) => void
  writeTo: (actor: WorkspaceActor, channel?: string) => void
  create: (seed?: TaskSeed) => void
  newChannel: () => void
  showNav: () => void
}

export const Overlays = createContext<OverlayOpeners | null>(null)

export function useOverlays() {
  const overlays = use(Overlays)
  if (!overlays) throw new Error('Missing overlays')
  return overlays
}

export function MenuButton() {
  const { showNav } = useOverlays()
  return (
    <button type="button" className="icon-btn -ml-1 md:hidden" onClick={showNav} aria-label="Apri navigazione">
      <MenuIcon className="size-5" />
    </button>
  )
}
