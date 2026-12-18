import Link from 'next/link'
import { ArrowRight, ChevronRight, CircleCheckBig, Plus, Users } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { channelPath, channelTasksPath, personPath, threadIn } from '@/lib/channels/routes'
import type { PeopleResponse } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { compareTasks, progressOf } from '@/lib/tasks/overview'
import type { TasksPage } from '@/lib/tasks/queries'
import { isFinished, needsReview } from '@/lib/tasks/state'
import type { Directory } from '@/lib/types'
import { cn } from '@/lib/utils'
import { PeopleButton } from './people-dialog'
import { NewTaskButton } from './task-composer'
import { TaskMeta, TaskPerson } from './task-card'
import { TaskStateBadge } from './task-state-badge'
import { ThreadLink } from './thread-link'

interface ChannelSummaryProps {
  channel: string
  tasks: TasksPage
  directory: Promise<Directory>
}

export function ChannelSummary({ channel, tasks, directory }: ChannelSummaryProps) {
  const base = channelPath(channel)
  const create = { seed: { channel }, directory, base, tasks }
  const items = tasks.items
  const open = items.filter((task) => !isFinished(task.state)).sort(compareTasks)
  const { done: completed, total, progress } = progressOf(items)
  const issues = items.filter((item) => needsReview(item.state))
  return (
    <>
      {total ? (
        <>
          <div className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <CircleCheckBig size={14} />
              {completed} di {total} completati
            </span>
            <span className="font-semibold text-foreground">{progress}%</span>
          </div>
          <div className="mt-2 mb-5 flex h-1.5 overflow-hidden rounded-full bg-[#e7eaf3]">
            <span className="bg-[#20ae82]" style={{ width: (completed / total) * 100 + '%' }} />
            <span className="bg-[#f7b157]" style={{ width: (issues.length / total) * 100 + '%' }} />
          </div>
          {tasks.next && <p className="subtle mb-3">Primi {items.length} task</p>}
          <div className="space-y-2.5">
            {[...new Set([...issues, ...open])].slice(0, 4).map((task) => (
              <ThreadLink
                id={task.id}
                href={threadIn(base, task.id)}
                className={cn(
                  'flex w-full min-w-0 flex-col gap-2 rounded-xl border bg-white p-3 text-left',
                  'shadow-[0_1px_2px_#30375208] hover:border-primary/35',
                )}
                key={task.id}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <TaskStateBadge state={task.state} />
                  <ChevronRight size={14} className="text-muted-foreground" />
                </span>
                <span className="line-clamp-2 text-[14px] leading-5 font-medium wrap-anywhere">{snippet(task.text)}</span>
                <TaskPerson task={task} />
                <TaskMeta task={task} className="empty:hidden" />
              </ThreadLink>
            ))}
          </div>
          <Link
            href={channelTasksPath(channel)}
            scroll={false}
            className="mt-4 flex items-center gap-1 text-[13px] font-medium text-primary hover:underline"
          >
            Tutti i task <ArrowRight size={14} />
          </Link>
        </>
      ) : (
        <div className="rounded-xl border border-dashed border-input p-4">
          <p className="subtle">Nessun task nel canale.</p>
          <NewTaskButton {...create} className="mt-3 flex items-center gap-1 text-sm font-medium text-primary">
            <Plus size={14} />
            Crea task
          </NewTaskButton>
        </div>
      )}
    </>
  )
}

interface ChannelPeopleProps {
  channel: string
  people: PeopleResponse
  directory: Promise<Directory>
  scheduledFiles: boolean
}

export function ChannelPeople({ channel, people: { people, agents }, directory, scheduledFiles }: ChannelPeopleProps) {
  const dialog = { people: { scope: 'channel' } as const, channel, directory, scheduledFiles }
  const count = people.length + agents.length
  const bots = agents.slice(0, 18 - Math.min(9, people.length))
  const members = [...bots, ...people.slice(0, 18 - bots.length)]
  if (!members.length) return null
  return (
    <section className="space-y-3 border-t pt-5">
      <h2>
        <PeopleButton
          {...dialog}
          className="flex min-h-8 w-full items-center gap-2 pr-2 text-[14px] font-semibold hover:text-primary"
          aria-label={`Persone e agenti nel canale ${count}`}
        >
          <Users size={15} className="text-muted-foreground" /> Nel canale{' '}
          <span className="text-xs font-normal text-muted-foreground">{count}</span>
          <ChevronRight size={15} className="ml-auto text-muted-foreground" />
        </PeopleButton>
      </h2>
      <div className="flex flex-wrap gap-1.5">
        {members.map((member) => (
          <Link
            className="group flex rounded-md outline-none"
            key={member.handle}
            href={personPath(member.handle)}
            title={`${member.name} · @${member.handle}`}
            aria-label={`Task di @${member.handle}`}
          >
            <Avatar
              {...member}
              size="sm"
              className="ring-primary/30 ring-offset-1 ring-offset-background group-hover:ring-2 group-focus-visible:ring-2"
            />
          </Link>
        ))}
        {count > members.length && (
          <PeopleButton
            {...dialog}
            className="rounded-md bg-secondary px-1.5 text-xs font-medium text-secondary-foreground hover:bg-accent hover:text-primary"
            aria-label={`+${count - members.length} · Mostra tutti i partecipanti`}
          >
            +{count - members.length}
          </PeopleButton>
        )}
      </div>
    </section>
  )
}
