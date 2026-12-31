'use client'

import { toast } from '@ui-sdk/react/toast'
import { Bell, BellRing } from 'lucide-react'
import { useOptimistic, useTransition } from 'react'

import { attempt } from '@/components/ui/action-form'
import { updateInbox } from '@/lib/inbox/actions'

import { useSpace } from './use-space'

export const FollowChannelButton = ({ channel, followed }: { channel: string; followed: boolean }) => {
  const space = useSpace()
  const [pending, start] = useTransition()
  const [following, setFollowing] = useOptimistic(followed)
  const label = following ? 'Stop following channel' : 'Follow channel in inbox'
  const toggle = () => {
    start(async () => {
      setFollowing(!following)
      const result = await attempt(async () => await updateInbox({ space, action: following ? 'unfollow' : 'follow', channel }))
      if (result.ok) {
        toast(following ? 'You stopped following the channel' : `Now following #${channel}`)
      } else {
        toast(result.error)
      }
    })
  }
  return (
    <button
      type="button"
      className="icon-btn"
      title={label}
      aria-label={label}
      aria-pressed={following}
      onClick={toggle}
      disabled={pending}
    >
      {following ? <BellRing /> : <Bell />}
    </button>
  )
}
