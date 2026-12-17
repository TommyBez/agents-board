'use client'

import { useEffect, useState } from 'react'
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
import { ErrorNote } from '@/components/ui/error-note'
import { MessageBody } from '@/components/ui/message-body'
import { useAction } from '@/components/ui/use-action'
import { viaPerson } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { AWAITING_APPROVAL, RETRY_WITH_DEV } from '@/lib/tasks/state'
import type { ChatTask } from '@/lib/types'
import { REFRESH, type ThreadData } from '@/lib/workspace'
import { ActorName } from './author'
import { useDates } from './dates'
import { useMutations } from './mutations'
import { useRoute } from './navigation'
import { TaskMeta, TaskPerson } from './task-card'
import { TASK_EDITS, type TaskEdit } from './task-dialogs'
import { TaskStateBadge } from './task-state-badge'
import { Options } from './ui'
import { useRefresh } from './workspace-data'

interface TaskDetailsProps {
  task: ChatTask
  dependencies: ThreadData['dependencies']
  onAnswer: () => void
}

export function TaskDetails({ task, dependencies, onAnswer }: TaskDetailsProps) {
  const { openThread, go } = useRoute()
  const { taskWork, retryTask } = useMutations()
  const { run, pending, error } = useAction()
  const [dialog, setDialog] = useState<{ edit: TaskEdit; task: ChatTask } | null>(null)
  const open = (edit: TaskEdit) => setDialog({ edit, task })
  const Dialog = dialog && TASK_EDITS[dialog.edit].Dialog
  const { can } = task
  const change = (action: 'claim' | 'renew' | 'release' | 'unblock') =>
    run(
      () => taskWork({ id: task.id, epoch: task.epoch, action }),
      () => {
        if (action === 'renew') toast('Presa in carico rinnovata')
      },
    )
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
          <button
            className="truncate text-[13px] font-medium text-primary hover:underline"
            onClick={() => go('progetti', { project: task.project })}
          >
            {task.project}
          </button>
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
            className="flex min-w-0 items-center gap-1.5 hover:text-primary"
            onClick={() => open('assign')}
            title="Cambia responsabile"
          >
            <TaskPerson task={task} />
            <Pencil size={12} className="shrink-0 text-muted-foreground" />
          </button>
        ) : (
          <TaskPerson task={task} />
        )}
        <TaskMeta task={task} />
      </div>
      <p className="subtle text-[12px]">
        Creato da <ActorName {...task.creator} />
        {task.creator.via && ` ${viaPerson(task.creator.via)}`}
      </p>
      {task.claimUntil && <Lease until={task.claimUntil} />}
      {dependencies.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="eyebrow">Dipende da</h3>
          {dependencies.map((item) => (
            <button
              type="button"
              key={item.id}
              className="block w-full min-w-0 rounded-lg border bg-white p-2 text-left hover:border-primary/35"
              onClick={() => openThread(item.id)}
            >
              <span className="flex items-center gap-2">
                <TaskStateBadge state={item.state} />
                <span className="min-w-0 flex-1 truncate text-[13px]">{snippet(item.text)}</span>
                <ChevronRight size={14} />
              </span>
              {item.result && <span className="subtle mt-1 line-clamp-3 wrap-anywhere">{item.result}</span>}
            </button>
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
      {task.reason && <p className="wrap-anywhere whitespace-pre-wrap text-muted-foreground">{task.reason}</p>}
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
      <ErrorNote error={error} />
      {Dialog && <Dialog task={dialog.task} onClose={() => setDialog(null)} />}
    </section>
  )
}

function Lease({ until }: { until: string }) {
  const [now, setNow] = useState(Date.now)
  const refresh = useRefresh()
  const { fullDate } = useDates()
  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= Date.parse(until)) {
        clearInterval(interval)
        void refresh(REFRESH.conversations)
      }
    }, 1000)
    return () => clearInterval(interval)
  }, [until, refresh])
  const s = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000))
  return (
    <p className="subtle flex items-center gap-1.5 text-[12px] tabular-nums" title={fullDate(until)}>
      <Clock size={13} />
      {s ? `Presa in carico per altri ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : 'Presa in carico scaduta'}
    </p>
  )
}
