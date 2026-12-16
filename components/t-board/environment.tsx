'use client'

import { createContext, use } from 'react'

interface Environment {
  viewer: string
  isAdmin: boolean
  scheduledFiles: boolean
  today: string | null
  compactMenus: boolean
  activity: 'connecting' | 'live' | 'offline'
}

export const EnvironmentContext = createContext<Environment | null>(null)

export function useEnvironment() {
  const environment = use(EnvironmentContext)
  if (!environment) throw new Error('Missing environment')
  return environment
}
