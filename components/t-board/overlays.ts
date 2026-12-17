'use client'

import { createContext, use } from 'react'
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
