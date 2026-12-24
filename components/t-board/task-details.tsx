import { toast } from '@ui-sdk/react/toast'
import { Ban, ChevronRight, CirclePause, Clock, Ellipsis, GitBranch, Hand, Pencil, UserRound } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'

import { attempt } from '@/components/ui/action-form'
import { useDialog } from '@/components/ui/dialog'
import { MessageBody } from '@/components/ui/message-body'
import type { ActionResult } from '@/lib/action-result'
import { projectPath, threadIn } from '@/lib/channels/routes'
import { viaPerson } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { INTERNAL } from '@/lib/spaces/identity'
import { retryTask, taskWork } from '@/lib/tasks/actions'
import type { TasksPage } from '@/lib/tasks/queries'
import { AWAITING_APPROVAL } from '@/lib/tasks/state'
import type { ChatTask, Directory, ThreadData } from '@/lib/types'

import { useDates } from './dates'
import { TaskActions } from './task-actions'
import type { ClaimChange } from './task-actions'
import { TaskMeta, TaskPerson } from './task-card'
import { TASK_EDITS, TaskEditDialog } from './task-dialogs'
import type { OpenEdit, TaskEdit } from './task-dialogs'
import { taskList } from './task-fields'
import { TaskStateBadge } from './task-state-badge'
import { ThreadLink } from './thread-link'
import { Options } from './ui'

interface TaskDetailsProps {
  task: ChatTask
  base: string
  dependencies: ThreadData['dependencies']
  directory: Promise<Directory>
  tasks: Promise<TasksPage>
  viewer: string
  onAnswer: () => void
}

export const TaskDetails = ({ task, base, dependencies, directory, tasks, viewer, onAnswer }: TaskDetailsProps) => {
  const [pending, start] = useTransition()
  const run = (call: () => Promise<ActionResult>, done?: string) => {
    start(async () => {
      const result = await attempt(call)
      if (!result.ok) {
        toast(result.error)
      } else if (done !== undefined) {
        toast(done)
      }
    })
  }
  const [editing, setEditing] = useState<OpenEdit | null>(null)
  const dialog = useDialog()
  const show = (edit: OpenEdit) => {
    setEditing(edit)
    dialog.handleShow()
  }
  const open = (edit: TaskEdit) => {
    show({ edit, task, tasks: taskList(task.channel, tasks) })
  }
  const answer = (question: string) => {
    show({ edit: 'answer', task, question })
  }
  const { can } = task
  const change = (action: ClaimChange) => {
    run(
      async () => await taskWork({ id: task.id, epoch: task.epoch, action }),
      action === 'renew' ? 'Presa in carico rinnovata' : undefined
    )
  }
  const menu = [
    {
      title: TASK_EDITS.fields.title,
      icon: Pencil,
      handleSelect: () => {
        open('fields')
      },
    },
    can.assign && {
      title: TASK_EDITS.assign.title,
      icon: UserRound,
      handleSelect: () => {
        open('assign')
      },
    },
    can.needs && {
      title: TASK_EDITS.needs.title,
      icon: GitBranch,
      handleSelect: () => {
        open('needs')
      },
    },
    can.block && {
      title: TASK_EDITS.block.title,
      icon: CirclePause,
      handleSelect: () => {
        open('block')
      },
    },
    can.held && {
      title: 'Rilascia task',
      icon: Hand,
      handleSelect: () => {
        change('release')
      },
    },
    can.cancel && {
      title: TASK_EDITS.cancel.title,
      icon: Ban,
      danger: true,
      handleSelect: () => {
        open('cancel')
      },
    },
  ]
  return (
    <section className="mx-4 mb-4 space-y-3 rounded-xl border bg-[#fafbfe] p-3.5 text-sm" aria-label="Dettagli task">
      <div className="flex items-center gap-2">
        <TaskStateBadge state={task.state} />
        {task.project && (
          <Link className="text-primary truncate text-[13px] font-medium hover:underline" href={projectPath(INTERNAL, task.project)}>
            {task.project}
          </Link>
        )}
        {can.edit && (
          <div className="ml-auto">
            <Options items={menu} title="Opzioni task" disabled={pending}>
              <Ellipsis />
            </Options>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {can.assign ? (
          <button
            type="button"
            className="hover:text-primary flex min-w-0 items-center gap-1.5"
            onClick={() => {
              open('assign')
            }}
            title="Cambia responsabile"
          >
            <TaskPerson task={task} />
            <Pencil size={12} className="text-muted-foreground shrink-0" />
          </button>
        ) : (
          <TaskPerson task={task} />
        )}
        <TaskMeta task={task} />
      </div>
      <p className="subtle text-[12px]">
        Creato da {task.creator.name}
        {task.creator.via !== undefined && ` ${viaPerson(task.creator.via)}`}
      </p>
      {task.claimUntil !== null && <Lease until={task.claimUntil} />}
      {dependencies.length > 0 && <TaskDependencies dependencies={dependencies} base={base} />}
      {task.blocked && <BlockedNotice blocked={task.blocked} onAnswer={can.answerInThread ? onAnswer : undefined} />}
      {task.result !== null && (
        <div className="rounded-lg bg-emerald-50 p-3 text-emerald-900">
          <h3 className="mb-1 text-[12px] font-semibold">Risultato</h3>
          <MessageBody text={task.result} />
        </div>
      )}
      {task.reason !== null && <p className="text-muted-foreground wrap-anywhere whitespace-pre-wrap">{task.reason}</p>}
      {can.manage && (
        <TaskActions
          task={task}
          pending={pending}
          onEdit={open}
          onAnswer={answer}
          onChange={change}
          onRetry={() => {
            run(async () => await retryTask({ id: task.id }))
          }}
        />
      )}
      {editing && (
        <TaskEditDialog
          key={dialog.key}
          open={dialog.open}
          editing={editing}
          directory={directory}
          viewer={viewer}
          onClose={dialog.handleClose}
        />
      )}
    </section>
  )
}

const TaskDependencies = ({ dependencies, base }: Pick<TaskDetailsProps, 'dependencies' | 'base'>) => (
  <div className="space-y-1.5">
    <h3 className="eyebrow">Dipende da</h3>
    {dependencies.map((item) => (
      <ThreadLink
        key={item.id}
        id={item.id}
        href={threadIn(base, item.id)}
        className="hover:border-primary/35 block w-full min-w-0 rounded-lg border bg-white p-2 text-left"
      >
        <span className="flex items-center gap-2">
          <TaskStateBadge state={item.state} />
          <span className="min-w-0 flex-1 truncate text-[13px]">{snippet(item.text)}</span>
          <ChevronRight size={14} />
        </span>
        {item.result !== null && <span className="subtle mt-1 line-clamp-3 wrap-anywhere">{item.result}</span>}
      </ThreadLink>
    ))}
  </div>
)

interface BlockedNoticeProps {
  blocked: NonNullable<ChatTask['blocked']>
  onAnswer?: () => void
}

const BlockedNotice = ({ blocked, onAnswer }: BlockedNoticeProps) => (
  <div className="rounded-lg bg-[#fff1de] p-3 text-[#774813]">
    <p className="text-[12px] font-semibold">{blocked.kind === AWAITING_APPROVAL ? 'Approvazione richiesta' : 'Serve una risposta'}</p>
    <p className="mt-1 wrap-anywhere whitespace-pre-wrap">{blocked.reason}</p>
    {onAnswer && (
      <button type="button" className="button small mt-2" onClick={onAnswer}>
        Rispondi a Dev
      </button>
    )}
  </div>
)

const Lease = ({ until }: { until: string }) => {
  const [now, setNow] = useState(Date.now)
  const router = useRouter()
  const { fullDate } = useDates()
  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= Date.parse(until)) {
        clearInterval(interval)
        router.refresh()
      }
    }, 1000)
    return () => {
      clearInterval(interval)
    }
  }, [until, router])
  const s = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000))
  return (
    <p className="subtle flex items-center gap-1.5 text-[12px] tabular-nums" title={fullDate(until)}>
      <Clock size={13} />
      {s ? `Presa in carico per altri ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : 'Presa in carico scaduta'}
    </p>
  )
}
