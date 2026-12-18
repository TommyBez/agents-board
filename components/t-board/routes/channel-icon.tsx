import 'server-only'
import { Hash, LockKeyhole } from 'lucide-react'
import { directory } from '@/app/(interno)/workspace'

export async function ChannelIcon({ channel }: { channel: string }) {
  const { channels } = await directory()
  if (!channels.find((item) => item.path === channel)?.isPrivate) return <Hash className="size-5 shrink-0 text-muted-foreground" />
  return <LockKeyhole className="size-[18px] shrink-0 text-muted-foreground" aria-label="Privato" />
}
