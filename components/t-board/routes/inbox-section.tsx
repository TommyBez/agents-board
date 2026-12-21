import 'server-only'
import { inbox } from '@/app/(interno)/workspace'
import type { InboxView } from '@/lib/inbox/model'

import { Inbox } from '../inbox'

export const InboxSection = async ({ view }: { view: InboxView }) => {
  const { items, more } = await inbox(view)
  return <Inbox view={view} rows={items} more={more} />
}
