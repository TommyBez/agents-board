import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import type { ComponentType, TextareaHTMLAttributes } from 'react'

import { FormDialog } from '@/components/ui/dialog'
import type { FormDialogProps } from '@/components/ui/dialog'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { threadIn } from '@/lib/channels/routes'
import { snippet } from '@/lib/messages/snippet'
import { assignTask, cancelTask, convertToTask, setTaskNeeds, taskWork, updateTaskFields } from '@/lib/tasks/actions'
import type { TaskFields } from '@/lib/tasks/labels'
import type { ChatMessage, ChatTask, Directory } from '@/lib/types'

import { AssigneeSelect } from './assignee-select'
import { ChannelTasks, FieldInputs, NeedsInput } from './task-fields'
import type { TaskList } from './task-fields'

interface TaskDialogProps {
  open: boolean
  task: ChatTask
  directory: Promise<Directory>
  viewer: string
  tasks: TaskList
  onClose: () => void
}

const TaskDialog = ({ task, children, ...form }: Pick<TaskDialogProps, 'task'> & Omit<FormDialogProps, 'cancel'>) => (
  <FormDialog {...form} cancel="Indietro">
    <p className="line-clamp-3 text-sm font-medium wrap-anywhere">{snippet(task.text)}</p>
    {children}
  </FormDialog>
)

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

const AssignDialog = ({ open, task, directory, onClose }: TaskDialogProps) => {
  const current = task.assignee?.handle ?? null
  const [assignee, setAssignee] = useState(current)
  return (
    <TaskDialog
      task={task}
      title={TASK_EDITS.assign.title}
      submit="Salva"
      action={async () => await assignTask({ id: task.id, assignee, expected: current })}
      open={open}
      onClose={onClose}
    >
      <AssigneeSelect directory={directory} channel={task.channel} value={assignee} onChange={setAssignee} allowDev={task.can.handToDev} />
    </TaskDialog>
  )
}

const FieldsDialog = ({ open, task, tasks, onClose }: TaskDialogProps) => {
  const [list, setList] = useState(tasks)
  const current: TaskFields = { project: task.project, priority: task.priority, due: task.due }
  const [fields, setFields] = useState(current)
  return (
    <TaskDialog
      task={task}
      title={TASK_EDITS.fields.title}
      submit="Salva"
      action={async () => await updateTaskFields({ id: task.id, fields, expected: current })}
      open={open}
      onClose={onClose}
    >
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
    </TaskDialog>
  )
}

const NeedsDialog = ({ open, task, tasks, onClose }: TaskDialogProps) => {
  const [list, setList] = useState(tasks)
  const [needs, setNeeds] = useState(task.needs)
  return (
    <TaskDialog
      task={task}
      title={TASK_EDITS.needs.title}
      submit="Salva"
      action={async () => await setTaskNeeds({ id: task.id, needs })}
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

const BlockDialog = ({ open, task, viewer, onClose }: TaskDialogProps) => {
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
      action={async () => await taskWork({ id: task.id, epoch: task.epoch, action: 'block', text, askOwner })}
      open={open}
      onClose={onClose}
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
    </TaskDialog>
  )
}

const CompleteDialog = ({ open, task, onClose }: TaskDialogProps) => {
  const [text, setText] = useState('')
  const { title } = TASK_EDITS.complete
  return (
    <TaskDialog
      task={task}
      title={title}
      submit={title}
      action={async () => await taskWork({ id: task.id, epoch: task.epoch, action: 'complete', text })}
      open={open}
      onClose={onClose}
    >
      <Note label="Risultato del lavoro" placeholder="Risultato o link…" value={text} onChange={setText} />
    </TaskDialog>
  )
}

const CancelDialog = ({ open, task, onClose }: TaskDialogProps) => {
  const { title } = TASK_EDITS.cancel
  return (
    <TaskDialog
      task={task}
      title={title}
      submit={title}
      danger
      action={async () => await cancelTask({ id: task.id })}
      open={open}
      onClose={onClose}
    >
      <p className="subtle">Il lavoro si interromperà. I task dipendenti resteranno in attesa.</p>
    </TaskDialog>
  )
}

export const ANSWER_TITLE = 'Rispondi e sblocca'

type AnswerDialogProps = Omit<TaskDialogProps, 'tasks'> & { question: string }

const AnswerDialog = ({ open, task, question, onClose }: AnswerDialogProps) => {
  const [text, setText] = useState('')
  const client = useRef<string | null>(null)
  return (
    <TaskDialog
      task={task}
      title={ANSWER_TITLE}
      submit={ANSWER_TITLE}
      disabled={!text.trim()}
      action={async () => {
        client.current ??= crypto.randomUUID()
        return await taskWork({ id: task.id, epoch: task.epoch, action: 'answer', text, clientId: client.current, question })
      }}
      open={open}
      onClose={onClose}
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
    </TaskDialog>
  )
}

export type TaskEdit = 'assign' | 'fields' | 'needs' | 'block' | 'complete' | 'cancel'

export const TASK_EDITS: Record<TaskEdit, { title: string; Dialog: ComponentType<TaskDialogProps> }> = {
  assign: { title: 'Assegna task', Dialog: AssignDialog },
  fields: { title: 'Modifica dettagli', Dialog: FieldsDialog },
  needs: { title: 'Modifica dipendenze', Dialog: NeedsDialog },
  block: { title: 'Blocca task', Dialog: BlockDialog },
  complete: { title: 'Completa task', Dialog: CompleteDialog },
  cancel: { title: 'Annulla task', Dialog: CancelDialog },
}

export type OpenEdit = { task: ChatTask } & ({ edit: TaskEdit; tasks: TaskList } | { edit: 'answer'; question: string })

type TaskEditDialogProps = Omit<TaskDialogProps, 'task' | 'tasks'> & { editing: OpenEdit }

export const TaskEditDialog = ({ editing, ...dialog }: TaskEditDialogProps) => {
  if (editing.edit === 'answer') {
    return <AnswerDialog {...dialog} task={editing.task} question={editing.question} />
  }
  const { Dialog } = TASK_EDITS[editing.edit]
  return <Dialog {...dialog} task={editing.task} tasks={editing.tasks} />
}

interface ConvertToTaskDialogProps {
  open: boolean
  message: ChatMessage
  directory: Promise<Directory>
  base?: string
  onClose: () => void
}

export const ConvertToTaskDialog = ({ open, message, directory, base, onClose }: ConvertToTaskDialogProps) => {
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
      open={open}
      onClose={onClose}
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
