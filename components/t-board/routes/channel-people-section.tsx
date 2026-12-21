import 'server-only'
import { directory } from '@/app/(interno)/workspace'
import { boardDeployment } from '@/lib/board/connection'
import { peopleIn } from '@/lib/mentions'

import { ChannelPeople } from '../channel-summary'

export const ChannelPeopleSection = async ({ channel }: { channel: string }) => {
  const known = directory()
  return (
    <ChannelPeople
      channel={channel}
      people={peopleIn(await known, channel)}
      directory={known}
      scheduledFiles={boardDeployment().scheduledFiles}
    />
  )
}
