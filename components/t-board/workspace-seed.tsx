'use client'

import { createContext, use, useLayoutEffect } from 'react'

type SeedData = Record<string, unknown>
export const Seed = createContext<((data: SeedData) => void) | null>(null)

export function WorkspaceSeed({ data }: { data: SeedData }) {
  const seed = use(Seed)
  useLayoutEffect(() => seed?.(data), [seed, data])
  return null
}
