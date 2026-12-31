import type { ReactNode } from 'react'

import { INTERNAL } from '@/lib/spaces/identity'

export const generateStaticParams = () => [{ space: INTERNAL }]

export default function SpaceLayout({ children }: { children: ReactNode }): ReactNode {
  return children
}
