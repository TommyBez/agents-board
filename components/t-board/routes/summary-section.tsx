import 'server-only'
import { channelTasks, directory } from '@/app/(interno)/workspace'
import { ChannelSummary } from '../channel-summary'

export async function SummarySection({ channel }: { channel: string }) {
  return <ChannelSummary channel={channel} tasks={await channelTasks(channel)} directory={directory()} />
}
