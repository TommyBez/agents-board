import Link from 'next/link'

import { Panel, subheading } from '@/components/ui/panel'
import type { ChannelWorkRow, ListedTask } from '@/lib/channels/manage'
import type { Space } from '@/lib/spaces/model'
import { threadPath } from '@/lib/spaces/routes'
import { TASK_STATE } from '@/lib/tasks/state'
import { stopState } from '@/lib/tasks/stops'

import { PARTICIPANT_ROW } from './layouts'

export const OPEN_WORK = 'task-aperti'

export const channelRow = (name: string): string => `canale-${name}`

export const taskStatus = ({ state, stop }: ListedTask, viewer: string): string =>
  stop ? stopState(stop, stop.waitsFor === viewer).label : TASK_STATE[state].name

interface OpenWorkProps {
  space: Pick<Space, 'path'>
  viewer: string
  work: ChannelWorkRow[]
}

const taskHref = ({ path }: OpenWorkProps['space'], { name, reads }: ChannelWorkRow, task: string): string =>
  reads ? threadPath(path, name, task) : `#${channelRow(name)}`

const channelTitle = ({ name, archived }: ChannelWorkRow): string => `#${name}${archived ? ', archiviato' : ''}`

const TaskLink = ({ href, title, detail }: { href: string; title: string; detail: string }) => (
  <li>
    <Link className="hover:bg-muted -mx-2 block rounded-lg px-2 py-2 text-sm" href={href}>
      <span className="line-clamp-2 font-medium wrap-anywhere">{title}</span>
      <span className="text-muted-foreground block wrap-anywhere">{detail}</span>
    </Link>
  </li>
)

export const OpenWork = ({ space, viewer, work }: OpenWorkProps) => {
  const uncovered = work.flatMap((channel) => channel.tasks.filter(({ covered }) => !covered).map((task) => ({ channel, task })))
  return (
    work.length > 0 && (
      <Panel>
        <div className="border-b p-5 sm:p-6">
          <h2 id={OPEN_WORK} className={`scroll-mt-4 ${subheading}`}>
            Task aperti
          </h2>
        </div>
        <div className={`space-y-4 ${PARTICIPANT_ROW}`}>
          {uncovered.length > 0 && (
            <section className="space-y-1">
              <h3 className="text-sm font-semibold">Senza responsabile</h3>
              <ul>
                {uncovered.map(({ channel, task }) => (
                  <TaskLink
                    key={task.id}
                    href={taskHref(space, channel, task.id)}
                    title={task.title}
                    detail={`${channelTitle(channel)} · ${taskStatus(task, viewer)}${task.assignee === null ? '' : ' · Da riassegnare'}`}
                  />
                ))}
              </ul>
            </section>
          )}
          <section className="space-y-1">
            <h3 className="text-sm font-semibold">Per canale</h3>
            {work.map((channel) => (
              <details key={channel.name}>
                <summary className="text-primary min-h-8 cursor-pointer text-sm font-medium wrap-anywhere">
                  {channelTitle(channel)} · {channel.tasks.length}
                </summary>
                <ul>
                  {channel.tasks.map((task) => (
                    <TaskLink
                      key={task.id}
                      href={taskHref(space, channel, task.id)}
                      title={task.title}
                      detail={`${taskStatus(task, viewer)} · ${task.assignee === null ? 'Senza responsabile' : `@${task.assignee}`}`}
                    />
                  ))}
                </ul>
              </details>
            ))}
          </section>
        </div>
      </Panel>
    )
  )
}
