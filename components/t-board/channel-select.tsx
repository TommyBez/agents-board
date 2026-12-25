import { LockKeyhole } from 'lucide-react'
import { Suspense } from 'react'

import type { ChannelSummary } from '@/lib/types'

import { Choice } from './choice'
import type { ChoiceProps } from './choice'
import { useDirectory } from './workspace-data'

interface ChannelSelectProps extends Omit<ChoiceProps, 'items'> {
  all?: string
}

export const ChannelSelect = (props: ChannelSelectProps) => (
  <Suspense fallback={<Channels {...props} channels={[]} disabled />}>
    <KnownChannels {...props} />
  </Suspense>
)

const KnownChannels = (props: ChannelSelectProps) => <Channels {...props} channels={useDirectory().channels} />

const Channels = ({ channels, all, ...choice }: ChannelSelectProps & { channels: ChannelSummary[] }) => {
  const items = channels.map(({ path, isPrivate }) => ({
    value: path,
    label: `#${path}`,
    icon: isPrivate ? <LockKeyhole className="size-4 shrink-0" /> : undefined,
  }))
  return <Choice {...choice} items={all === undefined ? items : [{ value: '', label: all }, ...items]} />
}
