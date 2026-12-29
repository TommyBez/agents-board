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
  'Perde subito l’accesso al canale, insieme ai suoi agenti.',
  'I suoi messaggi programmati in questo canale vengono annullati.',
  'In questo canale i task aperti, suoi, dei suoi agenti e quelli che ha dato agli agenti interni, restano senza responsabile.',
  'Le decisioni che ha chiesto qui vengono ritirate. Le decisioni in attesa di una sua risposta vanno chieste di nuovo.',
]
const CANCELED = ['Il lavoro si interrompe. I task che dipendono da questo restano in attesa.']
const ARCHIVED = ['Il canale sparisce per tutti e i suoi messaggi programmati vengono annullati. Puoi ripristinarlo da questa pagina.']

const ChannelName = ({ name, isPrivate }: { name: string; isPrivate: boolean }) => (
  <h4 className="flex items-start gap-1.5 text-sm font-semibold">
    {isPrivate && <LockKeyhole size={15} aria-label="Privato" className="mt-0.5 shrink-0" />}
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
        <button type="submit" className="button small" aria-label={`Sblocca ${title}`}>
          Sblocca
        </button>
      </ActionForm>
    )}
    {can.withdraw && <WithdrawForm id={id} epoch={epoch} title={title} />}
    {can.cancel && (
      <ActionForm
        action={cancelTask.bind(null, { id })}
        className="space-y-2"
        acknowledge={false}
        confirm={`Annulla ${title}`}
        effects={CANCELED}
      >
        <button type="submit" className="button small" aria-label={`Annulla ${title}`}>
          Annulla
        </button>
      </ActionForm>
    )}
  </div>
)

const OpenTasks = ({ space, viewer, receivers, tasks }: OpenTasksProps) => (
  <div className="bg-sidebar space-y-3 rounded-xl p-3 text-sm">
    <h5 className="font-semibold">Task aperti</h5>
    <ul className="divide-y">
      {tasks.map((task) => {
        const { id, title, assignee, can } = task
        return (
          <li key={id} className="py-3 first:pt-0 last:pb-0">
            <p className="font-medium wrap-anywhere">{title}</p>
            <p className="text-muted-foreground">
              {taskStatus(task, viewer)} · {assignee === null ? 'Senza responsabile' : `@${assignee}`}
            </p>
            <TaskOperations task={task} />
            {can.assign && receivers.length > 0 && (
              <details className="mt-2">
                <summary className="text-primary min-h-8 cursor-pointer font-medium">Riassegna</summary>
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
        {owner !== null && <p className="text-muted-foreground text-[13px]">Creato da @{owner}</p>}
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
                    confirm={`Rimuovi @${handle} da #${name}`}
                  >
                    <button type="submit" className="button small" aria-label={`Rimuovi @${handle}`}>
                      Rimuovi
                    </button>
                  </ActionForm>
                )}
              </PersonLine>
            </li>
          ))}
        </ul>
      ) : (
        <p className={body}>Nessuno ne fa parte.</p>
      )}
      {tasks.length > 0 && <OpenTasks space={space} viewer={viewer} receivers={receivers} tasks={tasks} />}
      <ActionForm
        action={archiveChannel.bind(null, target)}
        className="space-y-2"
        acknowledge={false}
        effects={ARCHIVED}
        confirm={`Archivia #${name}`}
      >
        <button type="submit" className="button small">
          <Archive />
          Archivia canale
        </button>
      </ActionForm>
    </li>
  )
}

export const PrivateChannels = ({ space, viewer, channels }: PrivateChannelsProps) =>
  channels.length > 0 && (
    <Panel>
      <div className="space-y-1.5 border-b p-5 sm:p-6">
        <h3 className={subheading}>Canali privati</h3>
        <p className={body}>Vedi chi ne fa parte e i task aperti. Le conversazioni restano riservate.</p>
      </div>
      <ul className="divide-y">
        {channels.map((channel) => (
          <PrivateChannel key={channel.name} space={space} viewer={viewer} channel={channel} />
        ))}
      </ul>
    </Panel>
  )

const stillOpen = (count: number): string => (count === 1 ? '1 task ancora aperto' : `${count} task ancora aperti`)

export const ArchivedChannels = ({ space, channels }: { space: Pick<Space, 'path'>; channels: ArchivedChannelRow[] }) =>
  channels.length > 0 && (
    <Panel>
      <div className="border-b p-5 sm:p-6">
        <h3 className={subheading}>Canali archiviati</h3>
      </div>
      <ul className="divide-y">
        {channels.map(({ name, isPrivate, archivedAt, archivedBy, openTasks }) => (
          <li key={name} className={`flex flex-wrap items-center justify-between gap-3 ${PARTICIPANT_ROW}`}>
            <div className="text-muted-foreground min-w-0 space-y-0.5 text-[13px]">
              <div className="text-foreground">
                <ChannelName name={name} isPrivate={isPrivate} />
              </div>
              <p>
                Archiviato il {formatDate(archivedAt, 'day')}
                {archivedBy !== null && ` da @${archivedBy}`}
              </p>
              {openTasks > 0 && <p>{stillOpen(openTasks)}</p>}
            </div>
            <ActionForm action={restoreChannel.bind(null, { space: space.path, channel: name })}>
              <button type="submit" className="button small">
                Ripristina
              </button>
            </ActionForm>
          </li>
        ))}
      </ul>
    </Panel>
  )
