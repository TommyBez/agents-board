import 'server-only'
import { Hash, LockKeyhole } from 'lucide-react'

import { directory } from '@/app/spaces/[space]/workspace'

export const ChannelIcon = async ({ space, channel }: { space: string; channel: string }) => {
  const { channels } = await directory(space)
  if (channels.find((item) => item.name === channel)?.isPrivate !== true) {
    return <Hash className="text-muted-foreground size-5 shrink-0" />
  }
  return <LockKeyhole className="text-muted-foreground size-[18px] shrink-0" aria-label="Private" />
}
