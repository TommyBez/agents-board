import 'server-only'
import { Hash, Search } from 'lucide-react'
import { Suspense } from 'react'

import { actors, directory, previewing } from '@/app/spaces/[space]/workspace'
import { Skeleton } from '@/components/skeleton'
import { RegionError } from '@/components/ui/region-error'

import { ChannelTabs, ChannelTaskButton } from './channel-tabs'
import { NavigationButton } from './panel-header'
import { ArchiveChannelAction, ChannelPeopleAction, FollowChannelAction } from './routes/channel-actions'
import { ChannelIcon } from './routes/channel-icon'
import { OutsidePreview } from './routes/outside-preview'
import { TaskCount } from './routes/task-count'
import { SearchButton } from './search'
import { ChannelActionsSkeleton, ChannelTabsSkeleton } from './skeletons'

export const ChannelHeader = ({ place }: { place: Promise<{ space: string; channel: string }> }) => (
  <header className="@container shrink-0 border-b">
    <div className="panel-header border-none">
      <NavigationButton />
      <h1 className="panel-title flex min-w-0 items-center gap-1.5">
        <Suspense fallback={<Hash className="text-muted-foreground size-5 shrink-0" />}>
          {place.then(({ space, channel }) => (
            <ChannelIcon space={space} channel={channel} />
          ))}
        </Suspense>
        <Suspense fallback={<Skeleton className="h-5 w-36" />}>
          {place.then(({ channel }) => (
            <span className="truncate">{channel}</span>
          ))}
        </Suspense>
      </h1>
      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        <Suspense fallback={<Skeleton className="mx-1 size-8 rounded-lg" />}>
          {place.then(({ space, channel }) => (
            <SearchButton
              readOnly={previewing(space)}
              scope={channel}
              channel={channel}
              actors={actors(space)}
              directory={directory(space)}
              className="icon-btn"
              title="Search in channel"
              aria-label="Search in channel"
            >
              <Search />
            </SearchButton>
          ))}
        </Suspense>
        <RegionError label="the channel actions">
          <Suspense fallback={<ChannelActionsSkeleton />}>
            {place.then(({ space, channel }) => (
              <OutsidePreview space={space}>
                <FollowChannelAction space={space} channel={channel} />
              </OutsidePreview>
            ))}
          </Suspense>
          <Suspense fallback={null}>
            {place.then(({ space, channel }) => (
              <OutsidePreview space={space}>
                <ArchiveChannelAction space={space} channel={channel} />
              </OutsidePreview>
            ))}
          </Suspense>
        </RegionError>
        <Suspense fallback={<Skeleton className="ml-1.5 h-9 w-10 rounded-lg @md:ml-3 @md:w-28" />}>
          {place.then(({ space, channel }) => (
            <OutsidePreview space={space}>
              <ChannelTaskButton channel={channel} directory={directory(space)} />
            </OutsidePreview>
          ))}
        </Suspense>
      </div>
    </div>
    <Suspense fallback={<ChannelTabsSkeleton />}>
      {place.then(({ space, channel }) => (
        <ChannelTabs
          channel={channel}
          taskCount={
            <RegionError>
              <Suspense fallback={null}>
                <TaskCount space={space} channel={channel} />
              </Suspense>
            </RegionError>
          }
          people={
            <RegionError>
              <Suspense fallback={<Skeleton className="size-8 rounded-lg" />}>
                <ChannelPeopleAction space={space} channel={channel} />
              </Suspense>
            </RegionError>
          }
        />
      ))}
    </Suspense>
  </header>
)
