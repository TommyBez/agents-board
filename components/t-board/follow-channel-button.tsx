'use client'

import { Bell, BellRing } from 'lucide-react'
import { useOptimistic, useTransition } from 'react'

import { attemptOrToast } from '@/components/ui/action-form'
import { Button } from '@/components/ui/button'
import { updateInbox } from '@/lib/inbox/actions'

export const FollowChannelButton = ({ channel, followed }: { channel: string; followed: boolean }) => {
  const [pending, start] = useTransition()
  const [following, setFollowing] = useOptimistic(followed)
  const label = following ? 'Non seguire più il canale' : 'Segui il canale in posta'
  const toggle = () => {
    start(async () => {
      setFollowing(!following)
      await attemptOrToast(
        async () => await updateInbox({ action: following ? 'unfollow' : 'follow', channel }),
        following ? 'Hai smesso di seguire il canale' : `Ora segui #${channel}`
      )
    })
  }
  return <Button icon={following ? BellRing : Bell} title={label} aria-pressed={following} onClick={toggle} disabled={pending} />
}
