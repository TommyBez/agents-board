'use client'

import { useParams } from 'next/navigation'
import { createContext, use } from 'react'
import type { ReactNode } from 'react'

import type { channelDirectory } from '@/lib/channels/directory'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import type { NamedActor } from '@/lib/types'

interface Workspace {
  directory: ReturnType<typeof channelDirectory>
  viewer: Promise<NamedActor>
  scheduledFiles: boolean
}

const WorkspaceContext = createContext<Workspace | null>(null)

export const WorkspaceData = ({ data, children }: { data: Workspace; children: ReactNode }) => (
  <WorkspaceContext value={data}>{children}</WorkspaceContext>
)

const useWorkspace = () => {
  const workspace = use(WorkspaceContext)
  if (!workspace) {
    throw new Error('Workspace data is missing')
  }
  return workspace
}

export const useDirectory = () => use(useWorkspace().directory)

export const useViewer = () => use(useWorkspace().viewer)

export const useScheduledFiles = () => useWorkspace().scheduledFiles

export const useChannel = () => useParams<{ channel?: string }>().channel ?? HOME_CHANNEL
