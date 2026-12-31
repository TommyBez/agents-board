import 'server-only'
import { inbox } from '@/app/spaces/[space]/workspace'
import { LiveUpdates } from '@/components/ui/live-updates'
import type { InboxView } from '@/lib/inbox/model'

import { Inbox } from '../inbox'

export const InboxSection = async ({ space, view }: { space: string; view: InboxView }) => {
  const { items, next, feed } = await inbox(space, view)
  return (
    <>
      {feed !== null && <LiveUpdates space={space} inboxCursor={feed} />}
      <Inbox view={view} rows={items} next={next} feed={feed} />
    </>
  )
}
