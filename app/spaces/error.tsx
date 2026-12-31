'use client'

import { SpaceUnavailable } from '@/components/spaces/unavailable'

export default function SpaceErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return <SpaceUnavailable retry={retry} />
}
