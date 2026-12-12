'use client'

import { useEffect, useRef, useState } from 'react'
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
import { DEV_PROFILE } from '@/lib/agents'
import type { ActionResult } from '@/lib/member-action'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { viaPerson } from '@/lib/mentions'
import type { ChatMessage, ChatTask } from '@/lib/types'
import { REFRESH, type ThreadData } from '@/lib/workspace'
import { AssigneeSelect } from './assignee-select'
import { useDates } from './dates'
import { useEnvironment } from './environment'
import { snippet } from './format'
import { MessageBody } from './message-body'
import { useMutations } from './mutations'
import { useRoute } from './navigation'
import { TaskMeta, TaskPerson } from './task-card'
import { FieldInputs, NeedsInput } from './task-fields'
import { TaskStateBadge } from './task-state-badge'
import { ErrorNote, Modal, More, Options, useAction } from './ui'
import { useRefresh, useTasks } from './workspace-data'

const titles = {
  assign: 'Assegna task',
  fields: 'Modifica dettagli',
  needs: 'Modifica dipendenze',
  block: 'Blocca task',
  complete: 'Completa task',
  cancel: 'Annulla task',
  answer: 'Rispondi e sblocca',
}
type Edit = keyof typeof titles

export function TaskDetails({ task, dependencies }: { task: ChatTask; dependencies: ThreadData['dependencies'] }) {
  const { openThread, go } = useRoute()
  const { taskWork, retryTask } = useMutations()
  const { run, pending, error } = useAction()
  const [dialog, setDialog] = useState<{ type: Edit; task: ChatTask } | null>(null)
  const edit = (type: Edit) => setDialog({ type, task })
  const { can } = task
  const dev = task.assignee?.handle === DEV_PROFILE
  const change = (action: 'claim' | 'renew' | 'release' | 'unblock') =>
    run(
      () => taskWork({ id: task.id, epoch: task.epoch, action }),
      () => {
        if (action === 'renew') toast('Presa in carico rinnovata')
      },
    )
  const menu = [
    { title: titles.fields, icon: Pencil, run: () => edit('fields') },
    can.assign && { title: titles.assign, icon: UserRound, run: () => edit('assign') },
    can.needs && { title: titles.needs, icon: GitBranch, run: () => edit('needs') },
    can.block && { title: titles.block, icon: CirclePause, run: () => edit('block') },
    can.held && { title: 'Rilascia task', icon: Hand, run: () => change('release') },
    can.cancel && { title: titles.cancel, icon: Ban, danger: true, run: () => edit('cancel') },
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
            onClick={() => edit('assign')}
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
        Creato da @{task.createdBy}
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
            {task.blocked.kind === 'awaiting_approval' ? 'Approvazione richiesta' : 'Serve una risposta'}
          </p>
          <p className="mt-1 wrap-anywhere whitespace-pre-wrap">{task.blocked.reason}</p>
          {dev && can.manage && (
            <button type="button" className="button small mt-2" onClick={() => document.getElementById('thread-reply')?.focus()}>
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
              onClick={() => edit('complete')}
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
              <button type="button" className="button small primary" onClick={() => edit('answer')} disabled={pending}>
                Rispondi e sblocca
              </button>
              <button type="button" className="button small" onClick={() => change('unblock')} disabled={pending}>
                Sblocca
              </button>
            </>
          )}
          {(can.reopen || can.redispatch) && (
            <button type="button" className="button small" disabled={pending} onClick={() => run(() => retryTask({ id: task.id }))}>
              <RotateCw />
              {dev ? 'Riprova con Dev' : 'Riapri'}
            </button>
          )}
          {can.assign && (
            <button type="button" className="button small" onClick={() => edit('fields')}>
              <Flag />
              Dettagli
            </button>
          )}
        </div>
      )}
      <ErrorNote error={error} />
      {dialog && <TaskEditor type={dialog.type} task={dialog.task} close={() => setDialog(null)} />}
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

function TaskEditor({ type, task, close }: { type: Edit; task: ChatTask; close: () => void }) {
  const [assignee, setAssignee] = useState(task.assignee?.handle ?? null)
  const [fields, setFields] = useState({ project: task.project, priority: task.priority, due: task.due })
  const [needs, setNeeds] = useState(task.needs)
  const [text, setText] = useState('')
  const [askOwner, setAskOwner] = useState(false)
  const { viewer } = useEnvironment()
  const owner = task.creator.via ?? task.creator.handle
  const client = useRef<string | null>(null)
  const { pending, run, error } = useAction()
  const { assignTask, cancelTask, setTaskNeeds, taskWork, updateTaskFields } = useMutations()
  const { id, epoch } = task

  function save(): Promise<ActionResult> {
    switch (type) {
      case 'assign':
        return assignTask({ id, assignee, expected: task.assignee?.handle ?? null })
      case 'fields':
        return updateTaskFields({ id, fields, expected: task.labels })
      case 'needs':
        return setTaskNeeds({ id, needs })
      case 'cancel':
        return cancelTask({ id })
      case 'complete':
        return taskWork({ id, epoch, action: type, text })
      case 'block':
        return taskWork({ id, epoch, action: type, text, askOwner })
      case 'answer':
        return taskWork({
          id,
          epoch,
          action: type,
          text,
          clientId: (client.current ??= crypto.randomUUID()),
          question: task.blocked!.reason,
        })
    }
  }

  return (
    <Modal title={titles[type]} onClose={close} busy={pending}>
      <form
        className="scroll-pane space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault()
          run(save, close)
        }}
      >
        <p className="line-clamp-3 text-sm font-medium wrap-anywhere">{snippet(task.text)}</p>
        <fieldset className="min-w-0 space-y-4" disabled={pending}>
          {type === 'assign' && (
            <AssigneeSelect channel={task.channel} value={assignee} onChange={setAssignee} allowDev={task.can.handToDev} />
          )}
          {(type === 'fields' || type === 'needs') && (
            <TaskProperties
              task={task}
              type={type}
              fields={fields}
              setFields={(patch) => setFields({ ...fields, ...patch })}
              needs={needs}
              setNeeds={setNeeds}
            />
          )}
          {type === 'cancel' && <p className="subtle">Il lavoro si interromperà. I task dipendenti resteranno in attesa.</p>}
          {type === 'answer' && <p className="rounded-lg bg-agent-soft p-3 text-sm wrap-anywhere">{task.blocked?.reason}</p>}
          {(type === 'answer' || type === 'block' || type === 'complete') && (
            <label className="label">
              {type === 'answer' ? 'Risposta nella conversazione' : type === 'block' ? 'Cosa serve per procedere?' : 'Risultato del lavoro'}
              <textarea
                className="field min-h-24 resize-y"
                autoFocus
                maxLength={MAX_TASK_RESULT}
                required={type !== 'complete'}
                value={text}
                onChange={(event) => {
                  client.current = null
                  setText(event.target.value)
                }}
                placeholder={type === 'complete' ? 'Risultato o link…' : undefined}
              />
              {type === 'answer' && <span className="subtle">Solo su Bacheca</span>}
            </label>
          )}
          {type === 'block' && owner !== viewer && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={askOwner}
                onChange={(event) => setAskOwner(event.target.checked)}
              />
              <span className="min-w-0 wrap-anywhere">Avvisa @{owner} nella conversazione</span>
            </label>
          )}
        </fieldset>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="button" disabled={pending} onClick={close}>
            Indietro
          </button>
          <button
            type="submit"
            className={type === 'cancel' ? 'button danger' : 'button primary'}
            disabled={pending || ((type === 'answer' || type === 'block') && !text.trim())}
          >
            {type === 'fields' || type === 'needs' || type === 'assign' ? 'Salva' : titles[type]}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function TaskProperties({
  task,
  type,
  fields,
  setFields,
  needs,
  setNeeds,
}: {
  task: ChatTask
  type: 'fields' | 'needs'
  fields: Pick<ChatTask, 'project' | 'priority' | 'due'>
  setFields: (fields: Partial<Pick<ChatTask, 'project' | 'priority' | 'due'>>) => void
  needs: string[]
  setNeeds: (ids: string[]) => void
}) {
  const list = useTasks(task.channel)
  if (type === 'fields') return <FieldInputs fields={fields} onChange={setFields} tasks={list.items} />
  const choices = list.items.filter((item) => item.id !== task.id && item.state !== 'canceled')
  return (
    <>
      <NeedsInput choices={choices} value={needs} onChange={setNeeds} />
      {!choices.length && !needs.length && <p className="subtle">Non ci sono altri task disponibili in questo canale.</p>}
      <More list={list} />
    </>
  )
}

export function ConvertToTaskDialog({ message, onClose }: { message: ChatMessage; onClose: () => void }) {
  const { openThread } = useRoute()
  const { pending, run, error } = useAction()
  const { convertToTask } = useMutations()
  const [assignee, setAssignee] = useState<string | null>(null)
  return (
    <Modal title="Trasforma in task" onClose={onClose} busy={pending}>
      <form
        className="scroll-pane space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault()
          run(
            () => convertToTask({ id: message.id, assignee }),
            () => {
              onClose()
              openThread(message.id)
            },
          )
        }}
      >
        <p className="line-clamp-5 rounded-xl bg-muted p-3 text-sm wrap-anywhere">{snippet(message.text)}</p>
        {/* Dev takes only its author's own instructions; on a plain message, that is who may edit it. */}
        <AssigneeSelect value={assignee} onChange={setAssignee} channel={message.channel} allowDev={message.viewerMayEdit} disabled={pending} />
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="button" disabled={pending} onClick={onClose}>
            Annulla
          </button>
          <button type="submit" className="button primary" disabled={pending}>
            Crea task
          </button>
        </div>
      </form>
    </Modal>
  )
}
