import { LockKeyhole } from 'lucide-react'
import { Suspense, use } from 'react'

import type { ChannelSummary, Directory } from '@/lib/types'

import { Choice } from './choice'
import type { ChoiceProps } from './choice'

export interface ChannelSelectProps extends Omit<ChoiceProps, 'items'> {
  channels: ChannelSummary[]
  all?: string
}

export const ChannelSelect = ({ channels, all, ...choice }: ChannelSelectProps) => {
  const items = channels.map(({ path, isPrivate }) => ({
    value: path,
    label: `#${path}`,
    icon: isPrivate ? <LockKeyhole className="size-4 shrink-0" /> : undefined,
  }))
  return <Choice {...choice} items={all === undefined ? items : [{ value: '', label: all }, ...items]} />
}

type DirectoryChannelSelectProps = Omit<ChannelSelectProps, 'channels'> & { directory: Promise<Directory> }

export const DirectoryChannelSelect = (props: DirectoryChannelSelectProps) => (
  <Suspense fallback={<ChannelSelect {...props} channels={[]} disabled />}>
    <DirectoryChannels {...props} />
  </Suspense>
)

const DirectoryChannels = ({ directory, ...choice }: DirectoryChannelSelectProps) => (
  <ChannelSelect {...choice} channels={use(directory).channels} />
)
