import { useRouter } from 'next/navigation'
import { useRef, useState, type ComponentType, type TextareaHTMLAttributes } from 'react'
import { FormDialog, type FormDialogProps } from '@/components/ui/dialog'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { threadIn } from '@/lib/channels/routes'
import { snippet } from '@/lib/messages/snippet'
import type { TaskFields } from '@/lib/tasks/labels'
import type { ChatMessage, ChatTask, Directory } from '@/lib/types'
import { assignTask, cancelTask, convertToTask, setTaskNeeds, taskWork, updateTaskFields } from '@/lib/tasks/actions'
import { AssigneeSelect } from './assignee-select'
import { ChannelTasks, FieldInputs, NeedsInput, type TaskList } from './task-fields'

interface TaskDialogProps {
  open: boolean
  task: ChatTask
  directory: Promise<Directory>
  viewer: string
  tasks: TaskList
  onClose: () => void
}

function TaskDialog({ task, children, ...form }: Pick<TaskDialogProps, 'task'> & Omit<FormDialogProps, 'cancel'>) {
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
        data-autofocus
        maxLength={MAX_TASK_RESULT}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && <span className="subtle">{hint}</span>}
    </label>
  )
}

function AssignDialog({ open, task, directory, onClose }: TaskDialogProps) {
  const current = task.assignee?.handle ?? null
  const [assignee, setAssignee] = useState(current)
  return (
    <TaskDialog
      task={task}
      title={TASK_EDITS.assign.title}
      submit="Salva"
      action={() => assignTask({ id: task.id, assignee, expected: current })}
      open={open}
      onClose={onClose}
    >
      <AssigneeSelect directory={directory} channel={task.channel} value={assignee} onChange={setAssignee} allowDev={task.can.handToDev} />
    </TaskDialog>
  )
}

function FieldsDialog({ open, task, tasks, onClose }: TaskDialogProps) {
  const [list, setList] = useState(tasks)
  const current: TaskFields = { project: task.project, priority: task.priority, due: task.due }
  const [fields, setFields] = useState(current)
  return (
    <TaskDialog
      task={task}
      title={TASK_EDITS.fields.title}
      submit="Salva"
      action={() => updateTaskFields({ id: task.id, fields, expected: current })}
      open={open}
      onClose={onClose}
    >
      <ChannelTasks list={list} onChange={setList}>
        {(items) => <FieldInputs fields={fields} onChange={(patch) => setFields({ ...fields, ...patch })} tasks={items} />}
      </ChannelTasks>
    </TaskDialog>
  )
}

function NeedsDialog({ open, task, tasks, onClose }: TaskDialogProps) {
  const [list, setList] = useState(tasks)
  const [needs, setNeeds] = useState(task.needs)
  return (
    <TaskDialog
      task={task}
      title={TASK_EDITS.needs.title}
      submit="Salva"
      action={() => setTaskNeeds({ id: task.id, needs })}
      open={open}
      onClose={onClose}
    >
      <ChannelTasks list={list} onChange={setList}>
        {(items, loaded) => {
          const choices = items.filter((item) => item.id !== task.id && item.state !== 'canceled')
          return (
            <>
              <NeedsInput choices={choices} value={needs} onChange={setNeeds} />
              {loaded && !choices.length && !needs.length && <p className="subtle">Non ci sono altri task disponibili in questo canale.</p>}
            </>
          )
        }}
      </ChannelTasks>
    </TaskDialog>
  )
}

function BlockDialog({ open, task, viewer, onClose }: TaskDialogProps) {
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
      action={() => taskWork({ id: task.id, epoch: task.epoch, action: 'block', text, askOwner })}
      open={open}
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

function CompleteDialog({ open, task, onClose }: TaskDialogProps) {
  const [text, setText] = useState('')
  const { title } = TASK_EDITS.complete
  return (
    <TaskDialog
      task={task}
      title={title}
      submit={title}
      action={() => taskWork({ id: task.id, epoch: task.epoch, action: 'complete', text })}
      open={open}
      onClose={onClose}
    >
      <Note label="Risultato del lavoro" placeholder="Risultato o link…" value={text} onChange={setText} />
    </TaskDialog>
  )
}

function CancelDialog({ open, task, onClose }: TaskDialogProps) {
  const { title } = TASK_EDITS.cancel
  return (
    <TaskDialog
      task={task}
      title={title}
      submit={title}
      danger
      action={() => cancelTask({ id: task.id })}
      open={open}
      onClose={onClose}
    >
      <p className="subtle">Il lavoro si interromperà. I task dipendenti resteranno in attesa.</p>
    </TaskDialog>
  )
}

function AnswerDialog({ open, task, onClose }: TaskDialogProps) {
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
      action={() => {
        client.current ??= crypto.randomUUID()
        return taskWork({ id: task.id, epoch: task.epoch, action: 'answer', text, clientId: client.current, question })
      }}
      open={open}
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

interface ConvertToTaskDialogProps {
  open: boolean
  message: ChatMessage
  directory: Promise<Directory>
  base?: string
  onClose: () => void
}

export function ConvertToTaskDialog({ open, message, directory, base, onClose }: ConvertToTaskDialogProps) {
  const router = useRouter()
  const [assignee, setAssignee] = useState<string | null>(null)
  return (
    <FormDialog
      title="Trasforma in task"
      submit="Crea task"
      action={() => convertToTask({ id: message.id, assignee })}
      onSuccess={() => {
        if (base) router.push(threadIn(base, message.id), { scroll: false })
      }}
      open={open}
      onClose={onClose}
    >
      <p className="line-clamp-5 rounded-xl bg-muted p-3 text-sm wrap-anywhere">{snippet(message.text)}</p>
      <AssigneeSelect
        directory={directory}
        channel={message.channel}
        value={assignee}
        onChange={setAssignee}
        allowDev={message.viewerMayHandToDev}
      />
    </FormDialog>
  )
}
