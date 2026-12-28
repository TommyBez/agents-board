'use client'

import { Textarea } from '@ui-sdk/react/textarea'
import { toast } from '@ui-sdk/react/toast'
import { TriggerMenuInput, createTriggerMenuController } from '@ui-sdk/react/trigger-menu'
import { ArrowDown, CircleAlert, GitBranch, Plus, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Suspense, use, useActionState, useMemo, useRef, useState } from 'react'
import type { ComponentProps, SubmitEvent } from 'react'

import { submitted } from '@/components/ui/action-form'
import type { Audience } from '@/components/ui/audience'
import { Modal, useDialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import type { ActionResult } from '@/lib/action-result'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { snippet } from '@/lib/messages/snippet'
import { channelTasksPath, threadIn } from '@/lib/spaces/routes'
import { planTasks } from '@/lib/tasks/actions'
import { blankPlan, createPlanDraftStore, hasPlanContent } from '@/lib/tasks/composer-drafts'
import type { PlanDraft, TaskSeed } from '@/lib/tasks/composer-drafts'
import { MAX_ASSIGNMENT_INPUT } from '@/lib/tasks/expected-result'
import { DEFAULT_FIELDS } from '@/lib/tasks/labels'
import { MAX_ATOMIC_PLAN as MAX_PLAN } from '@/lib/tasks/limits'
import {
  assignableHandles,
  planIncompatibilities,
  removeIncompatibleFromSteps,
  shouldSubmitOnEnter,
  stepProblem,
  withoutStep,
} from '@/lib/tasks/plan-step'
import type { NeedOrigins, PlanStep } from '@/lib/tasks/plan-step'
import type { TasksPage } from '@/lib/tasks/queries'
import type { Directory } from '@/lib/types'
import { cn } from '@/lib/utils'

import { AssigneeSelect } from './assignee-select'
import { useAudience } from './audience-line'
import { DirectoryChannelSelect } from './channel-select'
import { MentionButton, MentionMenu } from './mention-menu'
import { closeNavigation } from './sidebar-nav'
import { ChannelTasks, DueDate, FieldInputs, NeedsInput, ProjectInput, taskList } from './task-fields'
import { useSpace } from './use-space'

const COMPOSITION_CONFIRM_MS = 50
const drafts = createPlanDraftStore()

interface Composing {
  seed: TaskSeed
  known?: TasksPage | Promise<TasksPage>
}

export const useTaskComposer = (directory: Promise<Directory>, base?: string) => {
  const dialog = useDialog()
  const [composer, setComposer] = useState<Composing | null>(null)
  const create = (seed: TaskSeed, known?: Composing['known']) => {
    setComposer({ seed, known })
    dialog.handleShow()
  }
  const element = composer && (
    <TaskComposerDialog
      key={dialog.key}
      open={dialog.open}
      {...composer}
      directory={directory}
      base={base}
      onClose={dialog.handleClose}
      onReopen={(nextSeed) => {
        create(nextSeed)
      }}
    />
  )
  return { create, element }
}

interface NewTaskButtonProps extends Omit<ComponentProps<'button'>, 'type' | 'onClick'> {
  seed: TaskSeed | Promise<TaskSeed>
  directory: Promise<Directory>
  base?: string
  tasks?: TasksPage | Promise<TasksPage>
}

export const NewTaskButton = ({ seed, directory, base, tasks, ...button }: NewTaskButtonProps) => {
  const composer = useTaskComposer(directory, base)
  const open = async () => {
    composer.create(await seed, tasks)
  }
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        {...button}
        onClick={() => {
          void open()
        }}
      />
      {composer.element}
    </>
  )
}

interface TaskComposerDialogProps extends Composing {
  open: boolean
  directory: Promise<Directory>
  base?: string
  onClose: () => void
  onReopen: (seed: TaskSeed) => void
}

const stepOwner = ({ assignee, needs }: PlanStep) => {
  if (assignee !== null) {
    return `@${assignee}`
  }
  return needs.length ? 'Dopo le dipendenze' : 'Indipendente'
}

const hasAdvanced = (step: PlanStep, showProject: boolean) =>
  Boolean(step.expected || (!showProject && step.project) || step.needs.length || step.priority !== 'normal')

const TaskComposerDialog = ({ open, seed, known, directory, base, onClose, onReopen }: TaskComposerDialogProps) => {
  const router = useRouter()
  const space = useSpace()
  const showProject = seed.showProject === true
  const [current, setCurrent] = useState<{ id: string; draft: PlanDraft }>(() => {
    const existing = drafts.read(space, seed)
    return existing ? { id: existing.id, draft: existing.draft } : { id: crypto.randomUUID(), draft: blankPlan(seed) }
  })
  const { id: draftId, draft } = current
  const [list, setList] = useState(() => taskList(space, draft.channel, draft.channel === seed.channel ? known : undefined))
  const { channel, steps, active } = draft
  const needOrigins = draft.needOrigins ?? {}
  const step = steps[active]
  const [optionsOpen, setOptionsOpen] = useState(() => steps.length > 1 || hasAdvanced(step, showProject))
  const audience = useAudience({ directory, channel })
  const multi = steps.length > 1
  const hasDraft = hasPlanContent(draft, seed)

  const keep = (next: PlanDraft) => {
    drafts.save(draftId, space, seed, next)
    setCurrent({ id: draftId, draft: next })
  }
  const [state, formAction, pending] = useActionState(
    submitted(
      async () => {
        const knownDirectory = await directory
        const assignable = assignableHandles(knownDirectory, channel)
        const problems = steps.map((item) => stepProblem(item, steps, { channel, assignable, needOrigins }))
        const bad = problems.findIndex((problem) => problem !== null)
        if (bad !== -1) {
          keep({ ...draft, active: bad })
          return { ok: false, error: `Passaggio ${bad + 1} · ${problems[bad]}.` }
        }
        const clientId = draft.clientId ?? crypto.randomUUID()
        keep({ ...draft, clientId })
        const result = await planTasks({ space, channel, clientId, steps })
        if (result.ok && drafts.readById(draftId)?.draft.clientId === clientId) {
          drafts.remove(draftId)
        }
        return result
      },
      (result) => {
        onClose()
        closeNavigation()
        if (result.id !== undefined) {
          router.push(threadIn(base ?? channelTasksPath(space, channel), result.id), { scroll: false })
        }
      }
    ),
    null
  )
  const [dismissed, setDismissed] = useState<ActionResult | null>(null)
  const error = state !== dismissed && state?.ok === false ? state.error : null
  const update = (patch: Partial<PlanDraft>) => {
    setDismissed(state)
    keep({ ...draft, ...(patch.steps ? { clientId: undefined } : {}), ...patch })
  }
  const change = (patch: Partial<PlanStep>) => {
    update({ steps: steps.map((item, index) => (index === active ? { ...item, ...patch } : item)) })
  }
  const add = () => {
    const last = steps.at(-1)
    if (!last) {
      return
    }
    const nextKey = `s${Number(last.key.slice(1)) + 1}`
    setOptionsOpen(true)
    update({
      steps: [
        ...steps,
        { ...DEFAULT_FIELDS, key: nextKey, text: '', expected: '', assignee: null, project: last.project, needs: [last.key] },
      ],
      active: steps.length,
    })
  }
  const remove = () => {
    update({ steps: withoutStep(steps, step), active: Math.max(0, active - 1) })
  }
  const discard = () => {
    drafts.remove(draftId)
    onClose()
    if (hasDraft) {
      const reopenSeed: TaskSeed = { ...seed, channel: draft.channel }
      toast('Bozza eliminata', {
        action: {
          label: 'Annulla',
          onAction: () => {
            if (drafts.readById(draftId)) {
              return
            }
            drafts.save(draftId, space, reopenSeed, draft)
            onReopen(reopenSeed)
          },
        },
      })
    }
  }
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    const empty = steps.findIndex((item) => !item.text.trim())
    const basicProblems = steps.map((item) => stepProblem(item, steps, { channel, assignable: null, needOrigins }))
    const wrong = basicProblems.findIndex((problem) => problem !== null)
    if (empty === -1 && wrong === -1) {
      return
    }
    event.preventDefault()
    update({ active: empty === -1 ? wrong : empty })
  }
  const submitLabel = multi ? `Crea ${steps.length} task` : 'Crea task'
  const earlier = steps
    .slice(0, active)
    .map((item, index) => ({ id: item.key, text: `Passaggio ${index + 1} · ${item.text || 'Senza titolo'}` }))
  const footer = {
    channel,
    steps,
    needOrigins,
    error,
    audience,
    hasDraft,
    pending,
    submitLabel,
    onDiscard: discard,
  }
  return (
    <Modal
      open={open}
      title={multi ? 'Nuovo piano' : 'Nuovo task'}
      onClose={onClose}
      busy={pending}
      className={multi ? 'max-w-[810px]' : 'max-w-[580px]'}
    >
      <form className="flex min-h-0 flex-1 flex-col" action={formAction} onSubmit={submit}>
        <div className="scroll-pane">
          <fieldset disabled={pending} className="min-w-0 space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <DirectoryChannelSelect
                directory={directory}
                label="Canale"
                value={channel}
                compact
                className="min-w-0 flex-1 sm:max-w-[245px]"
                onChange={(next) => {
                  setList(taskList(space, next))
                  update({ channel: next })
                }}
              />
              <button
                type="button"
                className="button small max-sm:min-h-[42px]"
                onClick={add}
                disabled={steps.length >= MAX_PLAN}
                aria-label="Aggiungi passaggio"
              >
                <Plus />
                <span className="sm:hidden">Passaggio</span>
                <span className="hidden sm:inline">Aggiungi passaggio</span>
              </button>
            </div>
            <Suspense fallback={null}>
              <IncompatibilityNotice
                directory={directory}
                channel={channel}
                steps={steps}
                needOrigins={needOrigins}
                onRemove={(cleaned) => {
                  update({ steps: cleaned })
                }}
              />
            </Suspense>
            <div className={cn(multi && 'grid items-start gap-5 md:grid-cols-[200px_1fr]')}>
              {multi && (
                <PlanSteps
                  steps={steps}
                  active={active}
                  onSelect={(index) => {
                    if (hasAdvanced(steps[index], showProject)) {
                      setOptionsOpen(true)
                    }
                    update({ active: index })
                  }}
                />
              )}
              <div className="min-w-0 space-y-4" key={step.key}>
                <StepText
                  describedBy={audience.id}
                  directory={directory}
                  channel={channel}
                  value={step.text}
                  onChange={(text) => {
                    change({ text })
                  }}
                  index={multi ? active + 1 : 0}
                />
                <div className="grid gap-3.5 min-[460px]:grid-cols-2">
                  <AssigneeSelect
                    directory={directory}
                    channel={channel}
                    value={step.assignee}
                    onChange={(assignee) => {
                      change({ assignee })
                    }}
                  />
                  <DueDate
                    value={step.due}
                    onChange={(due) => {
                      change({ due })
                    }}
                  />
                </div>
                {showProject && (
                  <ProjectInput
                    value={step.project}
                    onChange={(project) => {
                      change({ project })
                    }}
                    list={list}
                  />
                )}
                <details open={optionsOpen} className="space-y-3">
                  <summary
                    className="text-primary cursor-pointer text-sm font-medium"
                    onClick={(event) => {
                      event.preventDefault()
                      setOptionsOpen((isOpen) => !isOpen)
                    }}
                  >
                    Altre opzioni
                  </summary>
                  <label className="label">
                    Risultato atteso (facoltativo)
                    <textarea
                      className="field"
                      rows={2}
                      maxLength={MAX_ASSIGNMENT_INPUT}
                      value={step.expected}
                      onChange={(event) => {
                        change({ expected: event.target.value })
                      }}
                    />
                  </label>
                  <div className={cn('grid gap-3.5', !showProject && 'min-[460px]:grid-cols-2')}>
                    <FieldInputs fields={step} onChange={change} list={list} withDue={false} withProject={!showProject} />
                  </div>
                  <ChannelTasks list={list} onChange={setList} label="Altri task del canale">
                    {(items) => (
                      <NeedsInput
                        choices={[...earlier, ...items.filter((item) => item.state !== 'canceled')]}
                        value={step.needs}
                        origins={needOrigins}
                        channel={channel}
                        onChange={(needs) => {
                          const nextOrigins = { ...needOrigins }
                          for (const id of needs) {
                            if (!steps.some((item) => item.key === id) && !Object.hasOwn(nextOrigins, id)) {
                              const found = items.find((item) => item.id === id)
                              if (found) {
                                nextOrigins[id] = { channel, text: found.text }
                              }
                            }
                          }
                          update({
                            needOrigins: nextOrigins,
                            steps: steps.map((item, index) => (index === active ? { ...item, needs } : item)),
                          })
                        }}
                      />
                    )}
                  </ChannelTasks>
                </details>
                {multi && (
                  <div className="flex justify-end">
                    <button type="button" className="filter-btn text-destructive" onClick={remove}>
                      <Trash2 />
                      Rimuovi passaggio
                    </button>
                  </div>
                )}
              </div>
            </div>
          </fieldset>
        </div>
        <Suspense fallback={<ComposerFooter {...footer} assignable={null} />}>
          <DirectoryComposerFooter {...footer} directory={directory} />
        </Suspense>
      </form>
    </Modal>
  )
}

interface IncompatibilityNoticeProps {
  directory: Promise<Directory>
  channel: string
  steps: PlanStep[]
  needOrigins: Readonly<NeedOrigins>
  onRemove: (cleaned: PlanStep[]) => void
}

const IncompatibilityNotice = ({ directory, channel, steps, needOrigins, onRemove }: IncompatibilityNoticeProps) => {
  const context = { channel, assignable: assignableHandles(use(directory), channel), needOrigins }
  const { assignees, needs } = planIncompatibilities(steps, context)
  if (!assignees.length && !needs.length) {
    return null
  }
  const assigneeLine =
    assignees.length === 1
      ? `@${assignees[0]} non è disponibile in #${channel}.`
      : `${assignees.map((handle) => `@${handle}`).join(', ')} non sono disponibili in #${channel}.`
  const needsLine =
    needs.length === 1
      ? `La dipendenza «${snippet(needs[0].text)}» appartiene a #${needs[0].channel}.`
      : `${needs.length} dipendenze appartengono ad altri canali (${[...new Set(needs.map((item) => `#${item.channel}`))].join(', ')}).`
  return (
    <output className="block space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-950">
      <div className="flex items-start gap-2">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-800" />
        <div className="min-w-0 flex-1 space-y-1">
          {assignees.length > 0 && <p>{assigneeLine}</p>}
          {needs.length > 0 && <p>{needsLine}</p>}
        </div>
      </div>
      <button
        type="button"
        className="button small"
        onClick={() => {
          onRemove(removeIncompatibleFromSteps(steps, context))
        }}
      >
        Rimuovi non compatibili
      </button>
    </output>
  )
}

interface ComposerFooterProps {
  channel: string
  steps: PlanStep[]
  needOrigins: Readonly<NeedOrigins>
  assignable: ReadonlySet<string> | null
  error: string | null
  audience: Audience
  hasDraft: boolean
  pending: boolean
  submitLabel: string
  onDiscard: () => void
}

const ComposerFooter = ({
  channel,
  steps,
  needOrigins,
  assignable,
  error,
  audience,
  hasDraft,
  pending,
  submitLabel,
  onDiscard,
}: ComposerFooterProps) => {
  const problems = steps.map((item) => stepProblem(item, steps, { channel, assignable, needOrigins }))
  const wrong = problems.findIndex((problem) => problem !== null)
  return (
    <div className="shrink-0 space-y-3 border-t bg-white px-5 py-4">
      <ErrorNote error={wrong === -1 ? error : `Passaggio ${wrong + 1} · ${problems[wrong]}.`} />
      <div className="@container flex flex-wrap items-center justify-end gap-2">
        {audience.line}
        <button type="button" className="button" disabled={pending} onClick={onDiscard}>
          {hasDraft ? 'Elimina bozza' : 'Annulla'}
        </button>
        <button type="submit" className="button primary" disabled={pending || wrong !== -1 || steps.some((item) => !item.text.trim())}>
          {pending ? 'Creazione…' : submitLabel}
        </button>
      </div>
    </div>
  )
}

const DirectoryComposerFooter = ({ directory, ...props }: Omit<ComposerFooterProps, 'assignable'> & { directory: Promise<Directory> }) => (
  <ComposerFooter {...props} assignable={assignableHandles(use(directory), props.channel)} />
)

interface PlanStepsProps {
  steps: PlanStep[]
  active: number
  onSelect: (index: number) => void
}

const PlanSteps = ({ steps, active, onSelect }: PlanStepsProps) => (
  <div className="flex max-w-full gap-1 overflow-x-auto md:flex-col">
    {steps.map((item, index) => (
      <button
        key={item.key}
        type="button"
        className={cn(
          'flex min-h-11 w-40 shrink-0 items-center gap-2 rounded-lg border p-2 text-left text-[13px] md:w-full',
          active === index ? 'border-primary/25 bg-accent text-primary' : 'hover:bg-muted border-transparent'
        )}
        onClick={() => {
          onSelect(index)
        }}
        aria-pressed={active === index}
      >
        <span className="grid size-5 shrink-0 place-items-center rounded-md border bg-white font-mono text-[11px]">{index + 1}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{snippet(item.text) || 'Senza titolo'}</span>
          <span className="text-muted-foreground flex items-center gap-1 truncate text-xs">
            {item.needs.length ? <ArrowDown className="size-3 shrink-0" /> : <GitBranch className="size-3 shrink-0" />}
            <span className="truncate">{stepOwner(item)}</span>
          </span>
        </span>
      </button>
    ))}
  </div>
)

interface StepTextProps {
  directory: Promise<Directory>
  channel: string
  describedBy: string
  value: string
  onChange: (value: string) => void
  index: number
}

const StepText = ({ directory, channel, describedBy, value, onChange, index }: StepTextProps) => {
  const menu = useMemo(() => createTriggerMenuController(), [])
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const compositionEnd = useRef(Number.NEGATIVE_INFINITY)
  return (
    <div className="label">
      <label htmlFor="step-text">{index ? `Passaggio ${index}` : 'Cosa c’è da fare?'}</label>
      <div className="relative">
        <MentionMenu directory={directory} channel={channel} controller={menu}>
          <TriggerMenuInput
            render={<Textarea />}
            ref={inputRef}
            id="step-text"
            aria-describedby={describedBy}
            value={value}
            data-autofocus
            rows={3}
            maxLength={MAX_TASK_TEXT}
            onChange={(e) => {
              onChange(e.target.value)
            }}
            onCompositionEnd={(event) => {
              compositionEnd.current = event.timeStamp
            }}
            onKeyDown={(event) => {
              if (
                shouldSubmitOnEnter(
                  {
                    key: event.key,
                    shiftKey: event.shiftKey,
                    metaKey: event.metaKey,
                    ctrlKey: event.ctrlKey,
                    isComposing: event.nativeEvent.isComposing || event.timeStamp - compositionEnd.current < COMPOSITION_CONFIRM_MS,
                    defaultPrevented: event.defaultPrevented,
                  },
                  {
                    menuOpen: menu.isOpen(),
                    multiStep: Boolean(index),
                    coarsePointer: matchMedia('(pointer: coarse)').matches,
                  }
                )
              ) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
            }}
            className="field max-h-56 min-h-24 resize-y pt-2.5 pr-10 text-[15px]"
          />
        </MentionMenu>
        <div className="absolute right-2 bottom-2">
          <MentionButton controller={menu} field={inputRef} />
        </div>
      </div>
    </div>
  )
}
