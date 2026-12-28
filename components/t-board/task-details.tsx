import { toast } from '@ui-sdk/react/toast'
import { Ban, ChevronRight, CircleHelp, Clock, Ellipsis, Flag, GitBranch, Hand, Stamp } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'

import { attempt } from '@/components/ui/action-form'
import { TaskDecisions } from '@/components/ui/decision'
import { useDialog } from '@/components/ui/dialog'
import { MessageBody } from '@/components/ui/message-body'
import { StopNotice } from '@/components/ui/stop-notice'
import type { ActionResult } from '@/lib/action-result'
import { viaPerson } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { projectPath, threadIn } from '@/lib/spaces/routes'
import { retryTask, taskWork } from '@/lib/tasks/actions'
import { askTitle } from '@/lib/tasks/decision-state'
import type { TasksPage } from '@/lib/tasks/queries'
import type { ChatTask, Directory, ThreadData } from '@/lib/types'
import { cn } from '@/lib/utils'

import { useAudience } from './audience-line'
import { useDates } from './dates'
import { TaskActions } from './task-actions'
import type { ClaimChange } from './task-actions'
import { TaskPerson } from './task-card'
import { EditFields, TASK_EDITS, TaskEditDialog } from './task-dialogs'
import type { OpenEdit, TaskEdit } from './task-dialogs'
import { TaskDue } from './task-due'
import { taskList } from './task-fields'
import { PRIORITY_NAMES, PRIORITY_TONES } from './task-labels'
import { TaskStateBadge } from './task-state-badge'
import { ThreadLink } from './thread-link'
import { Options } from './ui'
import { useSpace } from './use-space'

interface TaskDetailsProps {
  task: ChatTask
  base: string
  dependencies: ThreadData['dependencies']
  decisions: ThreadData['decisions']
  directory: Promise<Directory>
  tasks: Promise<TasksPage>
  viewer: string
  readOnly: boolean
  onAnswer: () => void
}

export const TaskDetails = ({ task, base, dependencies, decisions, directory, tasks, viewer, readOnly, onAnswer }: TaskDetailsProps) => {
  const space = useSpace()
  const audience = useAudience({ directory, channel: task.channel })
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
    show({ edit, task, tasks: taskList(space, task.channel, tasks), decisions })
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
    can.needs && {
      title: TASK_EDITS.needs.title,
      icon: GitBranch,
      handleSelect: () => {
        open('needs')
      },
    },
    can.question && {
      title: TASK_EDITS.question.title,
      icon: CircleHelp,
      handleSelect: () => {
        open('question')
      },
    },
    can.ask &&
      decisions.sides.some(({ contact, reads }) => reads && contact !== null && contact.handle !== viewer) && {
        title: askTitle(can.stopped),
        icon: Stamp,
        handleSelect: () => {
          open('decision')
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
        <TaskStateBadge {...task} />
        {menu.some(Boolean) && (
          <div className="ml-auto">
            <Options items={menu} title="Opzioni task" disabled={pending}>
              <Ellipsis />
            </Options>
          </div>
        )}
      </div>
      <StopNotice stop={task.stop} question={task.blocked?.reason}>
        {can.answerInThread && (
          <button type="button" className="button small mt-2" onClick={onAnswer}>
            Rispondi a Dev
          </button>
        )}
      </StopNotice>
      <TaskDecisions
        id={task.id}
        epoch={task.epoch}
        space={space}
        channel={task.channel}
        client={decisions.client}
        history={decisions.history}
        sides={decisions.sides}
        stopped={can.stopped}
        can={can}
        viewer={readOnly ? null : viewer}
        who={decisions.askedBy}
        canAddToChannel={decisions.canAddToChannel}
        canManageAccess={decisions.canManageAccess}
        audience={audience}
        onNewVersion={() => {
          open('decision')
        }}
      />
      {task.result !== null && (
        <div className="rounded-lg bg-emerald-50 p-3 text-emerald-900">
          <h3 className="mb-1 text-[12px] font-semibold">Risultato</h3>
          <MessageBody text={task.result} />
        </div>
      )}
      {task.reason !== null && <p className="text-muted-foreground wrap-anywhere whitespace-pre-wrap">{task.reason}</p>}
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
      <TaskMetadata
        task={task}
        tasks={tasks}
        onAssign={() => {
          open('assign')
        }}
      />
      <p className="subtle text-[12px]">
        Creato da {task.creator.name}
        {task.creator.via !== undefined && ` ${viaPerson(task.creator.via)}`}
      </p>
      <ExpectedText expected={task.expected} />
      {task.claimUntil !== null && <Lease until={task.claimUntil} />}
      {dependencies.length > 0 && <TaskDependencies dependencies={dependencies} base={base} />}
      {editing && (
        <TaskEditDialog
          key={dialog.key}
          open={dialog.open}
          editing={editing}
          directory={directory}
          viewer={viewer}
          onEdit={open}
          onClose={dialog.handleClose}
        />
      )}
    </section>
  )
}

const ExpectedText = ({ expected }: Pick<ChatTask, 'expected'>) =>
  expected &&
  !expected.inBody && (
    <div>
      <h3 className="mb-1 text-[12px] font-semibold">Risultato atteso</h3>
      <MessageBody text={expected.text} />
    </div>
  )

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
          <TaskStateBadge state={item.state} stop={item.stop} />
          <span className="min-w-0 flex-1 truncate text-[13px]">{snippet(item.text)}</span>
          <ChevronRight size={14} />
        </span>
        {item.result !== null && <span className="subtle mt-1 line-clamp-3 wrap-anywhere">{item.result}</span>}
      </ThreadLink>
    ))}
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
  if (s > 120) {
    return null
  }
  return (
    <p className="subtle flex items-center gap-1.5 text-[12px] tabular-nums" title={fullDate(until)}>
      <Clock size={13} />
      {s ? `Presa in carico per altri ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : 'Presa in carico scaduta'}
    </p>
  )
}

const TaskMetadata = ({ task, tasks, onAssign }: Pick<TaskDetailsProps, 'task' | 'tasks'> & { onAssign: () => void }) => {
  const [fieldsOpen, setFieldsOpen] = useState(false)
  const { can } = task
  const space = useSpace()
  return (
    <div className="space-y-2.5 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-muted-foreground block text-[11px] font-medium">Responsabile</span>
          <div className="mt-0.5">
            <TaskPerson task={task} />
          </div>
        </div>
        {can.assign && (
          <button type="button" className="button small" onClick={onAssign} title="Cambia responsabile">
            Cambia responsabile
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
        <div className="min-w-0 flex-1">
          <span className="text-muted-foreground block text-[11px] font-medium">Progetto, priorità e scadenza</span>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
            {task.project ? (
              <Link className="text-primary max-w-full truncate font-medium hover:underline" href={projectPath(space, task.project)}>
                {task.project}
              </Link>
            ) : (
              <span className="text-muted-foreground text-[12px]">Nessun progetto</span>
            )}
            <span className={cn('inline-flex items-center gap-1 text-[12px] font-medium', PRIORITY_TONES[task.priority])}>
              <Flag size={12} fill="currentColor" />
              {PRIORITY_NAMES[task.priority]}
            </span>
            {task.due ? (
              <span className="text-muted-foreground text-[12px]">
                <TaskDue task={task} due={task.due} />
              </span>
            ) : (
              <span className="text-muted-foreground text-[12px]">Nessuna scadenza</span>
            )}
          </div>
        </div>
        {can.edit && (
          <button
            className="button small"
            type="button"
            aria-expanded={fieldsOpen}
            title="Modifica progetto, priorità e scadenza"
            onClick={() => {
              setFieldsOpen(!fieldsOpen)
            }}
          >
            {fieldsOpen ? 'Chiudi' : 'Modifica'}
          </button>
        )}
      </div>
      {can.edit && fieldsOpen && (
        <div className="rounded-lg border bg-white p-3">
          <EditFields
            task={task}
            tasks={taskList(space, task.channel, tasks)}
            onClose={() => {
              setFieldsOpen(false)
            }}
          />
        </div>
      )}
    </div>
  )
}
