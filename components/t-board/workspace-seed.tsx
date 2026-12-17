'use client'

import { createContext, use, useLayoutEffect } from 'react'
import type { Key } from '@/lib/workspace'

export const Seed = createContext<((key: string, data: unknown) => void) | null>(null)

export function WorkspaceSeed<T>({ at, data }: { at: Key<T>; data: T }) {
  const seed = use(Seed)
  if (!seed) throw new Error('Missing seed')
  useLayoutEffect(() => seed(at, data), [seed, at, data])
  return null
}
