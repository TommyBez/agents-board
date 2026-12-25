import {
  Ban,
  Check,
  ChevronRight,
  CirclePause,
  Clock,
  Ellipsis,
  Flag,
  GitBranch,
  Hand,
  Pencil,
  Play,
  RotateCw,
  UserRound,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'

import { attemptOrToast } from '@/components/ui/action-form'
import { Button } from '@/components/ui/button'
import { useOpenDialog } from '@/components/ui/dialog'
import { MessageBody } from '@/components/ui/message-body'
import type { ActionResult } from '@/lib/action-result'
import { projectPath } from '@/lib/channels/routes'
import { viaPerson } from '@/lib/mentions'
import type { ThreadData } from '@/lib/messages/queries'
import { snippet } from '@/lib/messages/snippet'
import { retryTask, taskWork } from '@/lib/tasks/actions'
import type { TasksPage } from '@/lib/tasks/page'
import { AWAITING_APPROVAL, RETRY_WITH_DEV } from '@/lib/tasks/state'
import type { ChatTask } from '@/lib/types'

import { useDates } from './dates'
import { TaskMeta, TaskPerson } from './task-card'
import { TASK_EDITS } from './task-dialogs'
import type { TaskEdit } from './task-dialogs'
import { taskList } from './task-fields'
import { TaskStateBadge } from './task-state-badge'
import { ThreadLink } from './thread-link'
import { Options } from './ui'

interface TaskDetailsProps {
  task: ChatTask
  dependencies: ThreadData['dependencies']
  tasks: Promise<TasksPage>
  onAnswer: () => void
}

const useTaskOperations = ({ task, tasks }: Pick<TaskDetailsProps, 'task' | 'tasks'>) => {
  const { id, epoch, blocked, can } = task
  const [pending, start] = useTransition()
  const [dialog, show] = useOpenDialog()
  const run = (call: () => Promise<ActionResult>, done?: string) => () => {
    start(async () => {
      await attemptOrToast(call, done)
    })
  }
  const work = (action: 'claim' | 'renew' | 'release' | 'unblock', done?: string) =>
    run(async () => await taskWork({ id, epoch, action }), done)
  const open = (edit: TaskEdit) => () => {
    const { Dialog } = TASK_EDITS[edit]
    show(<Dialog task={task} tasks={taskList(task.channel, tasks)} />)
  }
  const option = (edit: TaskEdit, icon: LucideIcon) => ({ title: TASK_EDITS[edit].title, icon, handleSelect: open(edit) })
  return {
    pending,
    dialog,
    open,
    menu: [
      option('fields', Pencil),
      can.assign && option('assign', UserRound),
      can.needs && option('needs', GitBranch),
      can.block && option('block', CirclePause),
      can.held && { title: 'Rilascia task', icon: Hand, handleSelect: work('release') },
      can.cancel && { ...option('cancel', Ban), danger: true },
    ],
    buttons: [
      can.claim && { label: 'Prendi in carico', icon: Play, className: 'small primary', onClick: work('claim') },
      can.complete && { label: 'Completa', icon: Check, className: can.held ? 'small primary' : 'small', onClick: open('complete') },
      can.held && { label: 'Rinnova', icon: Clock, onClick: work('renew', 'Presa in carico rinnovata') },
      can.unblock && blocked !== null && { label: TASK_EDITS.answer.title, className: 'small primary', onClick: open('answer') },
      can.unblock && { label: 'Sblocca', onClick: work('unblock') },
      (can.reopen || can.redispatch) && {
        label: can.redispatch ? RETRY_WITH_DEV : 'Riapri',
        icon: RotateCw,
        onClick: run(async () => await retryTask({ id })),
      },
      can.edit && { label: 'Dettagli', icon: Flag, disabled: false, onClick: open('fields') },
    ],
  }
}

export const TaskDetails = ({ task, dependencies, tasks, onAnswer }: TaskDetailsProps) => {
  const { pending, dialog, open, menu, buttons } = useTaskOperations({ task, tasks })
  const { can, blocked } = task
  return (
    <section className="mx-4 mb-4 space-y-3 rounded-xl border bg-[#fafbfe] p-3.5 text-sm" aria-label="Dettagli task">
      <div className="flex items-center gap-2">
        <TaskStateBadge state={task.state} />
        {task.project && (
          <Link className="text-primary truncate text-[13px] font-medium hover:underline" href={projectPath(task.project)}>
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
            onClick={open('assign')}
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
      {dependencies.length > 0 && <TaskDependencies dependencies={dependencies} />}
      {blocked && (
        <div className="rounded-lg bg-[#fff1de] p-3 text-[#774813]">
          <p className="text-[12px] font-semibold">
            {blocked.kind === AWAITING_APPROVAL ? 'Approvazione richiesta' : 'Serve una risposta'}
          </p>
          <p className="mt-1 wrap-anywhere whitespace-pre-wrap">{blocked.reason}</p>
          {can.answerInThread && <Button label="Rispondi a Dev" className="small mt-2" onClick={onAnswer} />}
        </div>
      )}
      {task.result !== null && (
        <div className="rounded-lg bg-emerald-50 p-3 text-emerald-900">
          <h3 className="mb-1 text-[12px] font-semibold">Risultato</h3>
          <MessageBody text={task.result} />
        </div>
      )}
      {task.reason !== null && <p className="text-muted-foreground wrap-anywhere whitespace-pre-wrap">{task.reason}</p>}
      {can.manage && (
        <div className="flex flex-wrap gap-2 empty:hidden">
          {buttons.map((button) => button !== false && <Button key={button.label} className="small" disabled={pending} {...button} />)}
        </div>
      )}
      {dialog}
    </section>
  )
}

const TaskDependencies = ({ dependencies }: Pick<TaskDetailsProps, 'dependencies'>) => (
  <div className="space-y-1.5">
    <h3 className="eyebrow">Dipende da</h3>
    {dependencies.map((item) => (
      <ThreadLink
        key={item.id}
        id={item.id}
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
