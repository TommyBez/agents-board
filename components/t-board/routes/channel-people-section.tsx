import 'server-only'
import { directory, previewing } from '@/app/spazi/[space]/workspace'
import { boardDeployment } from '@/lib/board/connection'
import { peopleIn } from '@/lib/mentions'

import { ChannelPeople } from '../channel-summary'

export const ChannelPeopleSection = async ({ space, channel }: { space: string; channel: string }) => {
  const known = directory(space)
  return (
    <ChannelPeople
      space={space}
      channel={channel}
      people={peopleIn(await known, channel)}
      directory={known}
      readOnly={await previewing(space)}
      scheduledFiles={boardDeployment().scheduledFiles}
    />
  )
}
