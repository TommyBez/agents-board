import 'server-only'
import { channelTasks, directory } from '@/app/(interno)/workspace'

import { ChannelSummary } from '../channel-summary'

export const SummarySection = async ({ channel }: { channel: string }) => (
  <ChannelSummary channel={channel} tasks={await channelTasks(channel)} directory={directory()} />
)
