import { Suspense, use } from 'react'
import { LockKeyhole } from 'lucide-react'
import type { ChannelSummary, Directory } from '@/lib/types'
import { Choice, type ChoiceProps } from './choice'

export interface ChannelSelectProps extends Omit<ChoiceProps, 'items'> {
  channels: ChannelSummary[]
  all?: string
}

export function ChannelSelect({ channels, all, ...choice }: ChannelSelectProps) {
  const items = channels.map(({ path, isPrivate }) => ({
    value: path,
    label: '#' + path,
    icon: isPrivate ? <LockKeyhole className="size-4 shrink-0" /> : undefined,
  }))
  return <Choice {...choice} items={all ? [{ value: '', label: all }, ...items] : items} />
}

type DirectoryChannelSelectProps = Omit<ChannelSelectProps, 'channels'> & { directory: Promise<Directory> }

export function DirectoryChannelSelect(props: DirectoryChannelSelectProps) {
  return (
    <Suspense fallback={<ChannelSelect {...props} channels={[]} disabled />}>
      <DirectoryChannels {...props} />
    </Suspense>
  )
}

function DirectoryChannels({ directory, ...choice }: DirectoryChannelSelectProps) {
  return <ChannelSelect {...choice} channels={use(directory).channels} />
}
