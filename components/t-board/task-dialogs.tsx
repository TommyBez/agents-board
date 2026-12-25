import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import type { TextareaHTMLAttributes } from 'react'

import { FormDialog } from '@/components/ui/dialog'
import type { FormDialogProps } from '@/components/ui/dialog'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { threadIn } from '@/lib/channels/routes'
import type { ChatMessage } from '@/lib/messages/queries'
import { snippet } from '@/lib/messages/snippet'
import { assignTask, cancelTask, convertToTask, setTaskNeeds, taskWork, updateTaskFields } from '@/lib/tasks/actions'
import type { TaskFields } from '@/lib/tasks/labels'
import type { ChatTask, Directory } from '@/lib/types'

import { AssigneeSelect } from './assignee-select'
import { ChannelTasks, FieldInputs, NeedsInput } from './task-fields'
import type { TaskList } from './task-fields'

interface TaskDialogProps {
  task: ChatTask
  directory: Promise<Directory>
  viewer: string
  tasks: TaskList
}

interface TaskFormProps extends Pick<FormDialogProps, 'action' | 'children' | 'disabled'> {
  task: ChatTask
  edit: TaskEdit | 'answer'
}

const TaskForm = ({ task, edit, children, ...form }: TaskFormProps) => {
  const { title, submit = title, danger } = TASK_EDITS[edit]
  return (
    <FormDialog {...form} title={title} submit={submit} danger={danger} cancel="Indietro">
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

const Note = ({ label, hint, onChange, ...field }: NoteProps) => (
  <label className="label">
    {label}
    <textarea
      {...field}
      className="field min-h-24 resize-y"
      data-autofocus
      maxLength={MAX_TASK_RESULT}
      onChange={(event) => {
        onChange(event.target.value)
      }}
    />
    {hint !== undefined && <span className="subtle">{hint}</span>}
  </label>
)

const AssignDialog = ({ task, directory }: TaskDialogProps) => {
  const current = task.assignee?.handle ?? null
  const [assignee, setAssignee] = useState(current)
  return (
    <TaskForm task={task} edit="assign" action={async () => await assignTask({ id: task.id, assignee, expected: current })}>
      <AssigneeSelect directory={directory} channel={task.channel} value={assignee} onChange={setAssignee} allowDev={task.can.handToDev} />
    </TaskForm>
  )
}

const FieldsDialog = ({ task, tasks }: TaskDialogProps) => {
  const [list, setList] = useState(tasks)
  const current: TaskFields = { project: task.project, priority: task.priority, due: task.due }
  const [fields, setFields] = useState(current)
  return (
    <TaskForm task={task} edit="fields" action={async () => await updateTaskFields({ id: task.id, fields, expected: current })}>
      <ChannelTasks list={list} onChange={setList}>
        {(items) => (
          <FieldInputs
            fields={fields}
            onChange={(patch) => {
              setFields({ ...fields, ...patch })
            }}
            tasks={items}
          />
        )}
      </ChannelTasks>
    </TaskForm>
  )
}

const NeedsDialog = ({ task, tasks }: TaskDialogProps) => {
  const [list, setList] = useState(tasks)
  const [needs, setNeeds] = useState(task.needs)
  return (
    <TaskForm task={task} edit="needs" action={async () => await setTaskNeeds({ id: task.id, needs })}>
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
    </TaskForm>
  )
}

const BlockDialog = ({ task, viewer }: TaskDialogProps) => {
  const [text, setText] = useState('')
  const [askOwner, setAskOwner] = useState(false)
  const owner = task.creator.via ?? task.creator.handle
  return (
    <TaskForm
      task={task}
      edit="block"
      disabled={!text.trim()}
      action={async () => await taskWork({ id: task.id, epoch: task.epoch, action: 'block', text, askOwner })}
    >
      <Note label="Cosa serve per procedere?" required value={text} onChange={setText} />
      {owner !== viewer && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-primary size-4"
            checked={askOwner}
            onChange={(event) => {
              setAskOwner(event.target.checked)
            }}
          />
          <span className="min-w-0 wrap-anywhere">Avvisa @{owner} nella conversazione</span>
        </label>
      )}
    </TaskForm>
  )
}

const CompleteDialog = ({ task }: TaskDialogProps) => {
  const [text, setText] = useState('')
  return (
    <TaskForm task={task} edit="complete" action={async () => await taskWork({ id: task.id, epoch: task.epoch, action: 'complete', text })}>
      <Note label="Risultato del lavoro" placeholder="Risultato o link…" value={text} onChange={setText} />
    </TaskForm>
  )
}

const CancelDialog = ({ task }: TaskDialogProps) => (
  <TaskForm task={task} edit="cancel" action={async () => await cancelTask({ id: task.id })}>
    <p className="subtle">Il lavoro si interromperà. I task dipendenti resteranno in attesa.</p>
  </TaskForm>
)

const AnswerDialog = ({ task, question }: { task: ChatTask; question: string }) => {
  const [text, setText] = useState('')
  const client = useRef<string | null>(null)
  return (
    <TaskForm
      task={task}
      edit="answer"
      disabled={!text.trim()}
      action={async () => {
        client.current ??= crypto.randomUUID()
        return await taskWork({ id: task.id, epoch: task.epoch, action: 'answer', text, clientId: client.current, question })
      }}
    >
      <p className="bg-agent-soft rounded-lg p-3 text-sm wrap-anywhere">{question}</p>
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
    </TaskForm>
  )
}

const DIALOGS = {
  assign: AssignDialog,
  fields: FieldsDialog,
  needs: NeedsDialog,
  block: BlockDialog,
  complete: CompleteDialog,
  cancel: CancelDialog,
}

export type TaskEdit = keyof typeof DIALOGS

export const TASK_EDITS: Record<TaskEdit | 'answer', { title: string; submit?: string; danger?: boolean }> = {
  assign: { title: 'Assegna task', submit: 'Salva' },
  fields: { title: 'Modifica dettagli', submit: 'Salva' },
  needs: { title: 'Modifica dipendenze', submit: 'Salva' },
  block: { title: 'Blocca task' },
  complete: { title: 'Completa task' },
  cancel: { title: 'Annulla task', danger: true },
  answer: { title: 'Rispondi e sblocca' },
}

export type OpenEdit = { task: ChatTask } & ({ edit: TaskEdit; tasks: TaskList } | { edit: 'answer'; question: string })

export const TaskEditDialog = ({ editing, ...reader }: Pick<TaskDialogProps, 'directory' | 'viewer'> & { editing: OpenEdit }) => {
  if (editing.edit === 'answer') {
    return <AnswerDialog {...editing} />
  }
  const Dialog = DIALOGS[editing.edit]
  return <Dialog {...reader} {...editing} />
}

interface ConvertToTaskDialogProps {
  message: ChatMessage
  directory: Promise<Directory>
  base?: string
}

export const ConvertToTaskDialog = ({ message, directory, base }: ConvertToTaskDialogProps) => {
  const router = useRouter()
  const [assignee, setAssignee] = useState<string | null>(null)
  return (
    <FormDialog
      title="Trasforma in task"
      submit="Crea task"
      action={async () => await convertToTask({ id: message.id, assignee })}
      onSuccess={() => {
        if (base !== undefined) {
          router.push(threadIn(base, message.id), { scroll: false })
        }
      }}
    >
      <p className="bg-muted line-clamp-5 rounded-xl p-3 text-sm wrap-anywhere">{snippet(message.text)}</p>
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
