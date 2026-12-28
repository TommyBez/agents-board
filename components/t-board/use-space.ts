'use client'

import { useParams } from 'next/navigation'

export const useSpace = (): string => useParams<{ space: string }>().space
