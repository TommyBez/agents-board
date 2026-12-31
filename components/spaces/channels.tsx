import { Archive, LockKeyhole } from 'lucide-react'

import { ActionForm } from '@/components/ui/action-form'
import { WithdrawForm } from '@/components/ui/decision-form'
import { body, Panel, subheading } from '@/components/ui/panel'
import { archiveChannel, removeChannelMember, restoreChannel } from '@/lib/channels/actions'
import type { ArchivedChannelRow, OpenTask, PrivateChannelRow } from '@/lib/channels/manage'
import { formatDate } from '@/lib/dates'
import { sideTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { cancelTask, taskWork } from '@/lib/tasks/actions'
import { TASK_STATE } from '@/lib/tasks/state'
import { stopState } from '@/lib/tasks/stops'

import { PARTICIPANT_ROW } from './layouts'
import { PersonLine } from './person-line'
import { ReassignForm } from './reassign-form'

const taskStatus = ({ state, stop }: OpenTask, viewer: string): string =>
  stop ? stopState(stop, stop.waitsFor === viewer).label : TASK_STATE[state].name

const REMOVED_FROM_CHANNEL = [
  'Loses access to the channel right away, along with their agents.',
  'Their scheduled messages in this channel are canceled.',
  'In this channel, open tasks — theirs, their agents’ and those they gave to internal agents — become unassigned.',
  'Decisions they requested here are withdrawn. Decisions waiting for their answer must be requested again.',
]
const CANCELED = ['Work stops. Tasks that depend on this one stay waiting.']
const ARCHIVED = ['The channel disappears for everyone and its scheduled messages are canceled. You can restore it from this page.']

const ChannelName = ({ name, isPrivate }: { name: string; isPrivate: boolean }) => (
  <h4 className="flex items-start gap-1.5 text-sm font-semibold">
    {isPrivate && <LockKeyhole size={15} aria-label="Private" className="mt-0.5 shrink-0" />}
    <span className="min-w-0 wrap-anywhere">#{name}</span>
  </h4>
)

interface PrivateChannelsProps {
  space: Pick<Space, 'name' | 'path'>
  viewer: string
  channels: PrivateChannelRow[]
}

type OpenTasksProps = Omit<PrivateChannelsProps, 'channels'> & Pick<PrivateChannelRow, 'receivers' | 'tasks'>

const TaskOperations = ({ task: { id, title, epoch, can } }: { task: OpenTask }) => (
  <div className="mt-2 flex flex-wrap items-start gap-2 empty:hidden">
    {can.unblock && (
      <ActionForm action={taskWork.bind(null, { id, epoch, action: 'unblock' })}>
        <button type="submit" className="button small" aria-label={`Unblock ${title}`}>
          Unblock
        </button>
      </ActionForm>
    )}
    {can.withdraw && <WithdrawForm id={id} epoch={epoch} title={title} />}
    {can.cancel && (
      <ActionForm
        action={cancelTask.bind(null, { id })}
        className="space-y-2"
        acknowledge={false}
        confirm={`Cancel ${title}`}
        effects={CANCELED}
      >
        <button type="submit" className="button small" aria-label={`Cancel ${title}`}>
          Cancel
        </button>
      </ActionForm>
    )}
  </div>
)

const OpenTasks = ({ space, viewer, receivers, tasks }: OpenTasksProps) => (
  <div className="bg-sidebar space-y-3 rounded-xl p-3 text-sm">
    <h5 className="font-semibold">Open tasks</h5>
    <ul className="divide-y">
      {tasks.map((task) => {
        const { id, title, assignee, can } = task
        return (
          <li key={id} className="py-3 first:pt-0 last:pb-0">
            <p className="font-medium wrap-anywhere">{title}</p>
            <p className="text-muted-foreground">
              {taskStatus(task, viewer)} · {assignee === null ? 'Unassigned' : `@${assignee}`}
            </p>
            <TaskOperations task={task} />
            {can.assign && receivers.length > 0 && (
              <details className="mt-2">
                <summary className="text-primary min-h-8 cursor-pointer font-medium">Reassign</summary>
                <ReassignForm id={id} assignee={assignee} people={receivers} client={space.name} />
              </details>
            )}
          </li>
        )
      })}
    </ul>
  </div>
)

const PrivateChannel = ({ space, viewer, channel }: Omit<PrivateChannelsProps, 'channels'> & { channel: PrivateChannelRow }) => {
  const { name, owner, members, receivers, tasks } = channel
  const target = { space: space.path, channel: name }
  return (
    <li className={`space-y-4 ${PARTICIPANT_ROW}`}>
      <div className="space-y-0.5">
        <ChannelName name={name} isPrivate />
        {owner !== null && <p className="text-muted-foreground text-[13px]">Created by @{owner}</p>}
      </div>
      {members.length ? (
        <ul className="space-y-3">
          {members.map(({ handle, name: person, side }) => (
            <li key={handle}>
              <PersonLine person={{ handle, name: person, kind: 'human' }} aside={sideTitle(side, space.name)} detail={`@${handle}`}>
                {handle !== viewer && (
                  <ActionForm
                    action={removeChannelMember.bind(null, { ...target, handle })}
                    className="mt-2 space-y-2"
                    acknowledge={false}
                    effects={REMOVED_FROM_CHANNEL}
                    confirm={`Remove @${handle} from #${name}`}
                  >
                    <button type="submit" className="button small" aria-label={`Remove @${handle}`}>
                      Remove
                    </button>
                  </ActionForm>
                )}
              </PersonLine>
            </li>
          ))}
        </ul>
      ) : (
        <p className={body}>Nobody is in it.</p>
      )}
      {tasks.length > 0 && <OpenTasks space={space} viewer={viewer} receivers={receivers} tasks={tasks} />}
      <ActionForm
        action={archiveChannel.bind(null, target)}
        className="space-y-2"
        acknowledge={false}
        effects={ARCHIVED}
        confirm={`Archive #${name}`}
      >
        <button type="submit" className="button small">
          <Archive />
          Archive channel
        </button>
      </ActionForm>
    </li>
  )
}

export const PrivateChannels = ({ space, viewer, channels }: PrivateChannelsProps) =>
  channels.length > 0 && (
    <Panel>
      <div className="space-y-1.5 border-b p-5 sm:p-6">
        <h3 className={subheading}>Private channels</h3>
        <p className={body}>See who’s in them and their open tasks. Conversations stay private.</p>
      </div>
      <ul className="divide-y">
        {channels.map((channel) => (
          <PrivateChannel key={channel.name} space={space} viewer={viewer} channel={channel} />
        ))}
      </ul>
    </Panel>
  )

const stillOpen = (count: number): string => (count === 1 ? '1 task still open' : `${count} tasks still open`)

export const ArchivedChannels = ({ space, channels }: { space: Pick<Space, 'path'>; channels: ArchivedChannelRow[] }) =>
  channels.length > 0 && (
    <Panel>
      <div className="border-b p-5 sm:p-6">
        <h3 className={subheading}>Archived channels</h3>
      </div>
      <ul className="divide-y">
        {channels.map(({ name, isPrivate, archivedAt, archivedBy, openTasks }) => (
          <li key={name} className={`flex flex-wrap items-center justify-between gap-3 ${PARTICIPANT_ROW}`}>
            <div className="text-muted-foreground min-w-0 space-y-0.5 text-[13px]">
              <div className="text-foreground">
                <ChannelName name={name} isPrivate={isPrivate} />
              </div>
              <p>
                Archived on {formatDate(archivedAt, 'day')}
                {archivedBy !== null && ` by @${archivedBy}`}
              </p>
              {openTasks > 0 && <p>{stillOpen(openTasks)}</p>}
            </div>
            <ActionForm action={restoreChannel.bind(null, { space: space.path, channel: name })}>
              <button type="submit" className="button small">
                Restore
              </button>
            </ActionForm>
          </li>
        ))}
      </ul>
    </Panel>
  )
