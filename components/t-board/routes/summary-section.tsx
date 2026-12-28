import 'server-only'
import { channelTasks, directory, previewing } from '@/app/spazi/[space]/workspace'

import { ChannelSummary } from '../channel-summary'

export const SummarySection = async ({ space, channel }: { space: string; channel: string }) => (
  <ChannelSummary
    space={space}
    channel={channel}
    tasks={await channelTasks(space, channel)}
    directory={directory(space)}
    readOnly={await previewing(space)}
  />
)
