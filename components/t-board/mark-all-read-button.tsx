'use client'

import { toast } from '@ui-sdk/react/toast'
import { CheckCheck } from 'lucide-react'
import { useTransition } from 'react'

import { attempt } from '@/components/ui/action-form'
import { markAllInboxRead } from '@/lib/inbox/actions'

import { keptUnread, notifyInbox } from './kept-unread'

export const MarkAllReadButton = ({ space }: { space: string }) => {
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      className="button small"
      disabled={pending}
      onClick={() => {
        keptUnread.clear()
        start(async () => {
          const result = await attempt(async () => await markAllInboxRead({ space }))
          if (result.ok) {
            notifyInbox({ type: 'read-all', space })
          } else {
            toast(result.error)
          }
        })
      }}
    >
      <CheckCheck />
      Segna tutto come letto
    </button>
  )
}
