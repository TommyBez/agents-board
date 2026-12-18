'use client'

import { useOptimistic, useTransition } from 'react'
import { toast } from '@ui-sdk/react/toast'
import { Bell, BellRing } from 'lucide-react'
import { attempt } from '@/components/ui/action-form'
import { updateInbox } from '@/lib/inbox/actions'

export function FollowChannelButton({ channel, followed }: { channel: string; followed: boolean }) {
  const [pending, start] = useTransition()
  const [following, setFollowing] = useOptimistic(followed)
  const label = following ? 'Non seguire più il canale' : 'Segui il canale in posta'
  const toggle = () =>
    start(async () => {
      setFollowing(!following)
      const result = await attempt(() => updateInbox({ action: following ? 'unfollow' : 'follow', channel }))
      if (!result.ok) toast(result.error)
      else toast(following ? 'Hai smesso di seguire il canale' : `Ora segui #${channel}`)
    })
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
