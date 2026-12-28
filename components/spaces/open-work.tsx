import Link from 'next/link'

import { Panel, subheading } from '@/components/ui/panel'
import type { ChannelWorkRow, ListedTask } from '@/lib/channels/manage'
import type { Space } from '@/lib/spaces/model'
import { threadPath } from '@/lib/spaces/routes'
import { TASK_STATE } from '@/lib/tasks/state'
import { stopState } from '@/lib/tasks/stops'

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
  if (!work.length) {
    return null
  }
  const tasks = work.flatMap((channel) => channel.tasks.map((task) => ({ channel, task })))
  const uncovered = tasks.filter(({ task }) => !task.covered)
  const assigned = tasks.filter(({ task }) => task.covered)
  return (
    <Panel className="p-5 sm:p-6">
      <h3 id={OPEN_WORK} className={`scroll-mt-4 ${subheading}`}>
        Task aperti
      </h3>
      {uncovered.length > 0 && <h4 className="mt-4 text-sm font-semibold">Senza responsabile</h4>}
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
      {assigned.length > 0 && (
        <details className="mt-3">
          <summary className="text-primary cursor-pointer text-sm font-medium">Assegnati ({assigned.length})</summary>
          <ul>
            {assigned.map(({ channel, task }) => (
              <TaskLink
                key={task.id}
                href={taskHref(space, channel, task.id)}
                title={task.title}
                detail={`${channelTitle(channel)} · ${taskStatus(task, viewer)} · @${task.assignee}`}
              />
            ))}
          </ul>
        </details>
      )}
    </Panel>
  )
}
