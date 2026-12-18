import 'server-only'
import { Suspense } from 'react'
import { Hash, Search, Users } from 'lucide-react'
import { actors, directory } from '@/app/(interno)/workspace'
import { Skeleton } from '@/components/skeleton'
import { RegionError } from '@/components/ui/region-error'
import { boardDeployment } from '@/lib/board/connection'
import { ChannelTabs, ChannelTaskButton } from './channel-tabs'
import { MenuButton } from './panel-header'
import { PeopleButton } from './people-dialog'
import { ArchiveChannelAction, ChannelMembersAction, FollowChannelAction } from './routes/channel-actions'
import { ChannelIcon } from './routes/channel-icon'
import { TaskCount } from './routes/task-count'
import { SearchButton } from './search'
import { ChannelActionsSkeleton, ChannelTabsSkeleton } from './skeletons'

export function ChannelHeader({ channel }: { channel: Promise<string> }) {
  return (
    <header className="@container shrink-0 border-b">
      <div className="panel-header border-none">
        <MenuButton />
        <h1 className="panel-title flex min-w-0 items-center gap-1.5">
          <Suspense fallback={<Hash className="size-5 shrink-0 text-muted-foreground" />}>
            {channel.then((name) => (
              <ChannelIcon channel={name} />
            ))}
          </Suspense>
          <Suspense fallback={<Skeleton className="h-5 w-36" />}>
            {channel.then((name) => (
              <span className="truncate">{name}</span>
            ))}
          </Suspense>
        </h1>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <Suspense fallback={<Skeleton className="mx-1 size-8 rounded-lg" />}>
            {channel.then((name) => (
              <SearchButton
                scope={name}
                channel={name}
                actors={actors()}
                directory={directory()}
                className="icon-btn"
                title="Cerca nel canale"
                aria-label="Cerca nel canale"
              >
                <Search />
              </SearchButton>
            ))}
          </Suspense>
          <RegionError label="le azioni del canale">
            <Suspense fallback={null}>
              {channel.then((name) => (
                <ChannelMembersAction channel={name} />
              ))}
            </Suspense>
            <Suspense fallback={<ChannelActionsSkeleton />}>
              {channel.then((name) => (
                <FollowChannelAction channel={name} />
              ))}
            </Suspense>
            <Suspense fallback={null}>
              {channel.then((name) => (
                <ArchiveChannelAction channel={name} />
              ))}
            </Suspense>
          </RegionError>
          <Suspense fallback={<Skeleton className="ml-1.5 h-9 w-10 rounded-lg @md:ml-3 @md:w-28" />}>
            {channel.then((name) => (
              <ChannelTaskButton channel={name} directory={directory()} />
            ))}
          </Suspense>
        </div>
      </div>
      <Suspense fallback={<ChannelTabsSkeleton />}>
        {channel.then((name) => (
          <ChannelTabs
            channel={name}
            taskCount={
              <RegionError>
                <Suspense fallback={null}>
                  <TaskCount channel={name} />
                </Suspense>
              </RegionError>
            }
            people={
              <PeopleButton
                people={{ scope: 'channel' }}
                channel={name}
                directory={directory()}
                scheduledFiles={boardDeployment().scheduledFiles}
                aria-label="Persone e agenti nel canale"
                title="Persone e agenti nel canale"
                className="icon-btn"
              >
                <Users />
              </PeopleButton>
            }
          />
        ))}
      </Suspense>
    </header>
  )
}
