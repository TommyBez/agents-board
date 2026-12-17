'use client'

import { useRef, useState, type ComponentType, type TextareaHTMLAttributes } from 'react'
import { FormDialog, type FormDialogProps } from '@/components/ui/dialog'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { snippet } from '@/lib/messages/snippet'
import type { TaskFields } from '@/lib/tasks/labels'
import type { ChatMessage, ChatTask } from '@/lib/types'
import { AssigneeSelect } from './assignee-select'
import { useEnvironment } from './environment'
import { useMutations } from './mutations'
import { useRoute } from './navigation'
import { FieldInputs, NeedsInput } from './task-fields'
import { More } from './ui'
import { useTasks } from './workspace-data'

interface TaskDialogProps {
  task: ChatTask
  onClose: () => void
}

function TaskDialog({ task, children, ...form }: TaskDialogProps & Omit<FormDialogProps, 'cancel'>) {
  return (
    <FormDialog {...form} cancel="Indietro">
      <p className="line-clamp-3 text-sm font-medium wrap-anywhere">{snippet(task.text)}</p>
      {children}
    </FormDialog>
  )
}

interface NoteProps extends Pick<TextareaHTMLAttributes<HTMLTextAreaElement>, 'required' | 'placeholder'> {
  label: string
  hint?: string
  value: string
  onChange: (value: string) => void
}

function Note({ label, hint, onChange, ...field }: NoteProps) {
  return (
    <label className="label">
      {label}
      <textarea
        {...field}
        className="field min-h-24 resize-y"
        autoFocus
        maxLength={MAX_TASK_RESULT}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && <span className="subtle">{hint}</span>}
    </label>
  )
}

function AssignDialog({ task, onClose }: TaskDialogProps) {
  const { assignTask } = useMutations()
  const current = task.assignee?.handle ?? null
  const [assignee, setAssignee] = useState(current)
  return (
    <TaskDialog
      task={task}
      title={TASK_EDITS.assign.title}
      submit="Salva"
      onSubmit={() => assignTask({ id: task.id, assignee, expected: current })}
      onClose={onClose}
    >
      <AssigneeSelect channel={task.channel} value={assignee} onChange={setAssignee} allowDev={task.can.handToDev} />
    </TaskDialog>
  )
}

function FieldsDialog({ task, onClose }: TaskDialogProps) {
  const { updateTaskFields } = useMutations()
  const { items } = useTasks(task.channel)
  const current: TaskFields = { project: task.project, priority: task.priority, due: task.due }
  const [fields, setFields] = useState(current)
  return (
    <TaskDialog
      task={task}
      title={TASK_EDITS.fields.title}
      submit="Salva"
      onSubmit={() => updateTaskFields({ id: task.id, fields, expected: current })}
      onClose={onClose}
    >
      <FieldInputs fields={fields} onChange={(patch) => setFields({ ...fields, ...patch })} tasks={items} />
    </TaskDialog>
  )
}

function NeedsDialog({ task, onClose }: TaskDialogProps) {
  const { setTaskNeeds } = useMutations()
  const list = useTasks(task.channel)
  const [needs, setNeeds] = useState(task.needs)
  const choices = list.items.filter((item) => item.id !== task.id && item.state !== 'canceled')
  return (
    <TaskDialog
      task={task}
      title={TASK_EDITS.needs.title}
      submit="Salva"
      onSubmit={() => setTaskNeeds({ id: task.id, needs })}
      onClose={onClose}
    >
      <NeedsInput choices={choices} value={needs} onChange={setNeeds} />
      {!choices.length && !needs.length && <p className="subtle">Non ci sono altri task disponibili in questo canale.</p>}
      <More list={list} />
    </TaskDialog>
  )
}

function BlockDialog({ task, onClose }: TaskDialogProps) {
  const { viewer } = useEnvironment()
  const { taskWork } = useMutations()
  const [text, setText] = useState('')
  const [askOwner, setAskOwner] = useState(false)
  const owner = task.creator.via ?? task.creator.handle
  const { title } = TASK_EDITS.block
  return (
    <TaskDialog
      task={task}
      title={title}
      submit={title}
      disabled={!text.trim()}
      onSubmit={() => taskWork({ id: task.id, epoch: task.epoch, action: 'block', text, askOwner })}
      onClose={onClose}
    >
      <Note label="Cosa serve per procedere?" required value={text} onChange={setText} />
      {owner !== viewer && (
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
    </TaskDialog>
  )
}

function CompleteDialog({ task, onClose }: TaskDialogProps) {
  const { taskWork } = useMutations()
  const [text, setText] = useState('')
  const { title } = TASK_EDITS.complete
  return (
    <TaskDialog
      task={task}
      title={title}
      submit={title}
      onSubmit={() => taskWork({ id: task.id, epoch: task.epoch, action: 'complete', text })}
      onClose={onClose}
    >
      <Note label="Risultato del lavoro" placeholder="Risultato o link…" value={text} onChange={setText} />
    </TaskDialog>
  )
}

function CancelDialog({ task, onClose }: TaskDialogProps) {
  const { cancelTask } = useMutations()
  const { title } = TASK_EDITS.cancel
  return (
    <TaskDialog task={task} title={title} submit={title} danger onSubmit={() => cancelTask({ id: task.id })} onClose={onClose}>
      <p className="subtle">Il lavoro si interromperà. I task dipendenti resteranno in attesa.</p>
    </TaskDialog>
  )
}

function AnswerDialog({ task, onClose }: TaskDialogProps) {
  const { taskWork } = useMutations()
  const [text, setText] = useState('')
  const client = useRef<string | null>(null)
  const { title } = TASK_EDITS.answer
  const question = task.blocked!.reason
  return (
    <TaskDialog
      task={task}
      title={title}
      submit={title}
      disabled={!text.trim()}
      onSubmit={() => {
        client.current ??= crypto.randomUUID()
        return taskWork({ id: task.id, epoch: task.epoch, action: 'answer', text, clientId: client.current, question })
      }}
      onClose={onClose}
    >
      <p className="rounded-lg bg-agent-soft p-3 text-sm wrap-anywhere">{question}</p>
      <Note
        label="Risposta nella conversazione"
        hint="Solo su T-Board"
        required
        value={text}
        onChange={(value) => {
          client.current = null
          setText(value)
        }}
      />
    </TaskDialog>
  )
}

export type TaskEdit = 'assign' | 'fields' | 'needs' | 'block' | 'complete' | 'cancel' | 'answer'

export const TASK_EDITS: Record<TaskEdit, { title: string; Dialog: ComponentType<TaskDialogProps> }> = {
  assign: { title: 'Assegna task', Dialog: AssignDialog },
  fields: { title: 'Modifica dettagli', Dialog: FieldsDialog },
  needs: { title: 'Modifica dipendenze', Dialog: NeedsDialog },
  block: { title: 'Blocca task', Dialog: BlockDialog },
  complete: { title: 'Completa task', Dialog: CompleteDialog },
  cancel: { title: 'Annulla task', Dialog: CancelDialog },
  answer: { title: 'Rispondi e sblocca', Dialog: AnswerDialog },
}

export function ConvertToTaskDialog({ message, onClose }: { message: ChatMessage; onClose: () => void }) {
  const { openThread } = useRoute()
  const { convertToTask } = useMutations()
  const [assignee, setAssignee] = useState<string | null>(null)
  return (
    <FormDialog
      title="Trasforma in task"
      submit="Crea task"
      onSubmit={() => convertToTask({ id: message.id, assignee })}
      onDone={() => openThread(message.id)}
      onClose={onClose}
    >
      <p className="line-clamp-5 rounded-xl bg-muted p-3 text-sm wrap-anywhere">{snippet(message.text)}</p>
      <AssigneeSelect value={assignee} onChange={setAssignee} channel={message.channel} allowDev={message.viewerMayHandToDev} />
    </FormDialog>
  )
}
