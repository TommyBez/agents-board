import 'server-only'
import { inbox } from '@/app/spazi/[space]/workspace'
import type { InboxView } from '@/lib/inbox/model'

import { Inbox } from '../inbox'

export const InboxSection = async ({ space, view }: { space: string; view: InboxView }) => {
  const { items, next } = await inbox(space, view)
  return <Inbox view={view} rows={items} next={next} />
}
