import 'server-only'
import { Hash, LockKeyhole, Plus } from 'lucide-react'
import { Suspense } from 'react'

import { channelMembers, channelTasks, directory, followed } from '@/app/(interno)/workspace'
import { Skeleton } from '@/components/skeleton'
import { RegionError } from '@/components/ui/region-error'
import { isFinished } from '@/lib/tasks/state'

import { ArchiveChannelButton, FollowChannelButton } from './channel-actions'
import { ChannelMembers } from './channel-members'
import { ChannelTabs } from './channel-tabs'
import { NavigationButton } from './panel-header'
import { SearchButton } from './search'
import { ChannelActionsSkeleton, ChannelTabsSkeleton } from './skeletons'
import { NewTaskButton } from './task-composer'

interface ChannelProps {
  channel: Promise<string>
}

export const ChannelHeader = ({ channel }: ChannelProps) => {
  const members = channel.then(channelMembers)
  return (
    <header className="@container shrink-0 border-b">
      <div className="panel-header border-none">
        <NavigationButton />
        <h1 className="panel-title flex min-w-0 items-center gap-1.5">
          <Suspense fallback={<PublicIcon />}>
            <ChannelIcon channel={channel} />
          </Suspense>
          <Suspense fallback={<Skeleton className="h-5 w-36" />}>
            <span className="truncate">{channel}</span>
          </Suspense>
        </h1>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <SearchButton scoped title="Cerca nel canale" />
          <RegionError label="le azioni del canale">
            <Suspense fallback={null}>
              {Promise.all([channel, members]).then(([path, data]) => data.isPrivate && <ChannelMembers channel={path} data={data} />)}
            </Suspense>
            <Suspense fallback={<ChannelActionsSkeleton />}>
              {Promise.all([channel, followed()]).then(([path, channels]) => (
                <FollowChannelButton channel={path} followed={channels.includes(path)} />
              ))}
            </Suspense>
            <Suspense fallback={null}>
              {Promise.all([channel, members]).then(([path, data]) => data.viewerMayArchive && <ArchiveChannelButton channel={path} />)}
            </Suspense>
          </RegionError>
          <NewTaskButton className="button primary ml-1.5 px-2.5 @md:ml-3 @md:px-3" aria-label="Nuovo task" title="Nuovo task">
            <Plus />
            <span className="hidden @md:inline">Nuovo task</span>
          </NewTaskButton>
        </div>
      </div>
      <Suspense fallback={<ChannelTabsSkeleton />}>
        <ChannelTabs
          taskCount={
            <RegionError>
              <Suspense fallback={null}>
                <TaskCount channel={channel} />
              </Suspense>
            </RegionError>
          }
        />
      </Suspense>
    </header>
  )
}

const PublicIcon = () => <Hash className="text-muted-foreground size-5 shrink-0" />

const ChannelIcon = async ({ channel }: ChannelProps) => {
  const [path, { channels }] = await Promise.all([channel, directory()])
  return channels.find((item) => item.path === path)?.isPrivate === true ? (
    <LockKeyhole className="text-muted-foreground size-[18px] shrink-0" aria-label="Privato" />
  ) : (
    <PublicIcon />
  )
}

const TaskCount = async ({ channel }: ChannelProps) => {
  const tasks = await channelTasks(await channel)
  const count = tasks.items.filter((task) => !isFinished(task.state)).length
  return (
    count > 0 && (
      <span className="bg-secondary text-secondary-foreground rounded-md px-1.5 text-xs leading-5 font-medium tabular-nums">
        {count}
        {tasks.next !== null && '+'}
      </span>
    )
  )
}
