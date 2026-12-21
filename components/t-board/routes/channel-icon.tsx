import 'server-only'
import { Hash, LockKeyhole } from 'lucide-react'

import { directory } from '@/app/(interno)/workspace'

export const ChannelIcon = async ({ channel }: { channel: string }) => {
  const { channels } = await directory()
  if (channels.find((item) => item.path === channel)?.isPrivate !== true) {
    return <Hash className="text-muted-foreground size-5 shrink-0" />
  }
  return <LockKeyhole className="text-muted-foreground size-[18px] shrink-0" aria-label="Privato" />
}
