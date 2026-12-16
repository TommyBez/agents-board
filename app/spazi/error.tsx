'use client'

import { SpaceUnavailable } from '@/components/spaces/unavailable'

export default function SpaceErrorPage({ reset }: { reset: () => void }) {
  return <SpaceUnavailable retry={reset} />
}
