'use client'

import { LockKeyhole } from 'lucide-react'
import { Choice, type ChoiceProps } from './choice'
import { useDirectory } from './workspace-data'

export function ChannelSelect({ all, ...choice }: Omit<ChoiceProps, 'items'> & { all?: string }) {
  const { channels = [] } = useDirectory()
  const items = channels.map(({ path, isPrivate }) => ({
    value: path,
    label: '#' + path,
    icon: isPrivate ? <LockKeyhole className="size-4 shrink-0" /> : undefined,
  }))
  return <Choice {...choice} items={all ? [{ value: '', label: all }, ...items] : items} />
}
