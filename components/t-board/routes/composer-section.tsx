import 'server-only'
import { directory, viewerActor } from '@/app/(interno)/workspace'
import { boardDeployment } from '@/lib/board/connection'
import { ChannelComposer } from '../composer'

export function ComposerSection({ channel }: { channel: string }) {
  return (
    <ChannelComposer
      key={channel}
      channel={channel}
      directory={directory()}
      viewer={viewerActor()}
      scheduledFiles={boardDeployment().scheduledFiles}
    />
  )
}
