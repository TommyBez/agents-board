import { toast } from '@ui-sdk/react/toast'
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
import { retryTask, taskWork } from '@/lib/tasks/actions'
import type { TasksPage } from '@/lib/tasks/queries'
import { AWAITING_APPROVAL, RETRY_WITH_DEV } from '@/lib/tasks/state'
import type { ChatTask, Directory, ThreadData } from '@/lib/types'

import { useDates } from './dates'
import { TaskMeta, TaskPerson } from './task-card'
import { TASK_EDITS } from './task-dialogs'
import type { TaskEdit } from './task-dialogs'
import { taskList } from './task-fields'
import type { TaskList } from './task-fields'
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
  const run = (call: () => Promise<ActionResult>, done?: string) =>
    start(async () => {
      const result = await attempt(call)
      if (!result.ok) {
        toast(result.error)
      } else if (done) {
        toast(done)
      }
    })
  const [editing, setEditing] = useState<{ edit: TaskEdit; task: ChatTask; tasks: TaskList } | null>(null)
  const dialog = useDialog()
  const open = (edit: TaskEdit) => {
    setEditing({ edit, task, tasks: taskList(task.channel, tasks) })
    dialog.show()
  }
  const Dialog = editing && TASK_EDITS[editing.edit].Dialog
  const { can } = task
  const change = (action: 'claim' | 'renew' | 'release' | 'unblock') =>
    run(() => taskWork({ id: task.id, epoch: task.epoch, action }), action === 'renew' ? 'Presa in carico rinnovata' : undefined)
  const menu = [
    { title: TASK_EDITS.fields.title, icon: Pencil, run: () => open('fields') },
    can.assign && { title: TASK_EDITS.assign.title, icon: UserRound, run: () => open('assign') },
    can.needs && { title: TASK_EDITS.needs.title, icon: GitBranch, run: () => open('needs') },
    can.block && { title: TASK_EDITS.block.title, icon: CirclePause, run: () => open('block') },
    can.held && { title: 'Rilascia task', icon: Hand, run: () => change('release') },
    can.cancel && { title: TASK_EDITS.cancel.title, icon: Ban, danger: true, run: () => open('cancel') },
  ]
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
            onClick={() => open('assign')}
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
        {task.creator.via && ` ${viaPerson(task.creator.via)}`}
      </p>
      {task.claimUntil && <Lease until={task.claimUntil} />}
      {dependencies.length > 0 && (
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
              {item.result && <span className="subtle mt-1 line-clamp-3 wrap-anywhere">{item.result}</span>}
            </ThreadLink>
          ))}
        </div>
      )}
      {task.blocked && (
        <div className="rounded-lg bg-[#fff1de] p-3 text-[#774813]">
          <p className="text-[12px] font-semibold">
            {task.blocked.kind === AWAITING_APPROVAL ? 'Approvazione richiesta' : 'Serve una risposta'}
          </p>
          <p className="mt-1 wrap-anywhere whitespace-pre-wrap">{task.blocked.reason}</p>
          {can.answerInThread && (
            <button type="button" className="button small mt-2" onClick={onAnswer}>
              Rispondi a Dev
            </button>
          )}
        </div>
      )}
      {task.result && (
        <div className="rounded-lg bg-emerald-50 p-3 text-emerald-900">
          <h3 className="mb-1 text-[12px] font-semibold">Risultato</h3>
          <MessageBody text={task.result} />
        </div>
      )}
      {task.reason && <p className="text-muted-foreground wrap-anywhere whitespace-pre-wrap">{task.reason}</p>}
      {can.manage && (
        <div className="flex flex-wrap gap-2 empty:hidden">
          {can.claim && (
            <button type="button" className="button small primary" disabled={pending} onClick={() => change('claim')}>
              <Play />
              Prendi in carico
            </button>
          )}
          {can.complete && (
            <button
              type="button"
              className={can.held ? 'button small primary' : 'button small'}
              disabled={pending}
              onClick={() => open('complete')}
            >
              <Check />
              Completa
            </button>
          )}
          {can.held && (
            <button type="button" className="button small" onClick={() => change('renew')} disabled={pending}>
              <Clock />
              Rinnova
            </button>
          )}
          {can.unblock && (
            <>
              <button type="button" className="button small primary" onClick={() => open('answer')} disabled={pending}>
                {TASK_EDITS.answer.title}
              </button>
              <button type="button" className="button small" onClick={() => change('unblock')} disabled={pending}>
                Sblocca
              </button>
            </>
          )}
          {(can.reopen || can.redispatch) && (
            <button type="button" className="button small" disabled={pending} onClick={() => run(() => retryTask({ id: task.id }))}>
              <RotateCw />
              {can.redispatch ? RETRY_WITH_DEV : 'Riapri'}
            </button>
          )}
          {can.edit && (
            <button type="button" className="button small" onClick={() => open('fields')}>
              <Flag />
              Dettagli
            </button>
          )}
        </div>
      )}
      {Dialog && (
        <Dialog
          key={dialog.key}
          open={dialog.open}
          task={editing.task}
          tasks={editing.tasks}
          directory={directory}
          viewer={viewer}
          onClose={dialog.close}
        />
      )}
    </section>
  )
}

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
    return () => clearInterval(interval)
  }, [until, router])
  const s = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000))
  return (
    <p className="subtle flex items-center gap-1.5 text-[12px] tabular-nums" title={fullDate(until)}>
      <Clock size={13} />
      {s ? `Presa in carico per altri ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : 'Presa in carico scaduta'}
    </p>
  )
}
