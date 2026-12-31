'use client'

import Link from 'next/link'

import { HOME_CHANNEL } from '@/lib/channels/policy'
import { channelPath } from '@/lib/spaces/routes'

import { useSpace } from './use-space'

export const HomeLink = () => (
  <Link href={channelPath(useSpace(), HOME_CHANNEL)} className="text-primary font-medium hover:underline">
    Back to #{HOME_CHANNEL}
  </Link>
)
