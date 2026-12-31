import { peopleIn } from '../mentions'
import type { Directory } from '../types'
import { assignmentRoom } from './expected-result'
import type { TaskFields } from './labels'
import { MAX_NEEDS } from './limits'

export interface PlanStep extends TaskFields {
  key: string
  text: string
  expected: string
  assignee: string | null
  needs: string[]
}

export interface NeedOrigin {
  channel: string
  text: string
}

export type NeedOrigins = Record<string, NeedOrigin>

export const withoutStep = (steps: PlanStep[], removed: PlanStep) =>
  steps
    .filter((step) => step.key !== removed.key)
    .map((step) => {
      if (!step.needs.includes(removed.key)) {
        return step
      }
      const needs = step.needs.flatMap((id) => (id === removed.key ? removed.needs : [id]))
      return { ...step, needs: [...new Set(needs)] }
    })

export const assignableHandles = (directory: Directory, channel: string): ReadonlySet<string> => {
  const { people, agents } = peopleIn(directory, channel)
  return new Set([
    ...people.map((person) => person.handle),
    ...agents.filter((agent) => agent.canWrite !== false).map((agent) => agent.handle),
  ])
}

export const isPlanStepKey = (steps: readonly Pick<PlanStep, 'key'>[], id: string): boolean => steps.some((step) => step.key === id)

export const incompatibleNeedsOf = (
  step: Pick<PlanStep, 'needs'>,
  steps: readonly Pick<PlanStep, 'key'>[],
  channel: string,
  needOrigins: Readonly<NeedOrigins>
): string[] => step.needs.filter((id) => !isPlanStepKey(steps, id) && Object.hasOwn(needOrigins, id) && needOrigins[id].channel !== channel)

export const isAssigneeIncompatible = (assignee: string | null, assignable: ReadonlySet<string> | null): boolean =>
  assignee !== null && assignable !== null && !assignable.has(assignee)

export interface CompatibilityContext {
  channel: string
  assignable: ReadonlySet<string> | null
  needOrigins: Readonly<NeedOrigins>
}

export interface PlanIncompatibility {
  assignees: string[]
  needs: { id: string; channel: string; text: string }[]
}

export const planIncompatibilities = (steps: readonly PlanStep[], context: CompatibilityContext): PlanIncompatibility => {
  const assignees = new Set<string>()
  const needs = new Map<string, { id: string; channel: string; text: string }>()
  for (const step of steps) {
    if (step.assignee !== null && isAssigneeIncompatible(step.assignee, context.assignable)) {
      assignees.add(step.assignee)
    }
    for (const id of incompatibleNeedsOf(step, steps, context.channel, context.needOrigins)) {
      if (!needs.has(id)) {
        needs.set(id, { id, ...context.needOrigins[id] })
      }
    }
  }
  return { assignees: [...assignees], needs: [...needs.values()] }
}

export const removeIncompatibleFromSteps = (steps: readonly PlanStep[], context: CompatibilityContext): PlanStep[] =>
  steps.map((step) => {
    const badAssignee = isAssigneeIncompatible(step.assignee, context.assignable)
    const badNeeds = new Set(incompatibleNeedsOf(step, steps, context.channel, context.needOrigins))
    if (!badAssignee && badNeeds.size === 0) {
      return step
    }
    return {
      ...step,
      assignee: badAssignee ? null : step.assignee,
      needs: badNeeds.size === 0 ? step.needs : step.needs.filter((id) => !badNeeds.has(id)),
    }
  })

export const stepProblem = (step: PlanStep, steps: readonly PlanStep[], context: CompatibilityContext): string | null => {
  if (step.needs.length > MAX_NEEDS) {
    return `at most ${MAX_NEEDS} dependencies`
  }
  const room = assignmentRoom(step.text, step.expected)
  if (step.expected.trim() && room < 0) {
    return `shorten the text by ${-room} ${room === -1 ? 'character' : 'characters'}`
  }
  if (step.assignee !== null && isAssigneeIncompatible(step.assignee, context.assignable)) {
    return `@${step.assignee} is not available in #${context.channel}`
  }
  const badNeeds = incompatibleNeedsOf(step, steps, context.channel, context.needOrigins)
  if (badNeeds.length > 0) {
    return badNeeds.length === 1 ? '1 dependency belongs to another channel' : `${badNeeds.length} dependencies belong to another channel`
  }
  return null
}

export interface EnterKeyEvent {
  key: string
  shiftKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  isComposing: boolean
  defaultPrevented: boolean
}

export const shouldSubmitOnEnter = (
  event: EnterKeyEvent,
  { menuOpen, multiStep, coarsePointer }: { menuOpen: boolean; multiStep: boolean; coarsePointer: boolean }
): boolean => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.defaultPrevented || menuOpen) {
    return false
  }
  if (event.metaKey || event.ctrlKey) {
    return true
  }
  return !multiStep && !coarsePointer
}
