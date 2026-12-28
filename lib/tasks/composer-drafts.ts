import { DEFAULT_FIELDS } from './labels'
import type { NeedOrigins, PlanStep } from './plan-step'

export interface TaskSeed {
  channel: string
  project?: string
  assignee?: string
  showProject?: boolean
}

export interface PlanDraft {
  channel: string
  steps: PlanStep[]
  active: number
  clientId?: string
  needOrigins?: NeedOrigins
}

export const blankPlan = ({ channel, project, assignee }: TaskSeed): PlanDraft => ({
  channel,
  active: 0,
  steps: [{ ...DEFAULT_FIELDS, key: 's1', text: '', expected: '', needs: [], project: project ?? '', assignee: assignee ?? null }],
})

export const hasPlanContent = ({ steps }: PlanDraft, seed: TaskSeed): boolean => {
  if (steps.length > 1) {
    return true
  }
  const [step] = steps
  return (
    Boolean(step.text.trim()) ||
    Boolean(step.expected.trim()) ||
    step.needs.length > 0 ||
    Boolean(step.due) ||
    step.priority !== 'normal' ||
    step.assignee !== (seed.assignee ?? null) ||
    step.project !== (seed.project ?? '')
  )
}

export const draftDestinationKey = (space: string, seed: Pick<TaskSeed, 'channel' | 'project' | 'assignee'>): string =>
  JSON.stringify([space, seed.channel, seed.project ?? '', seed.assignee ?? ''])

const MAX_DRAFTS = 24

export interface StoredDraft {
  id: string
  space: string
  key: string
  project?: string
  draft: PlanDraft
}

export const createPlanDraftStore = (limit = MAX_DRAFTS) => {
  const entries: StoredDraft[] = []
  const findIndexById = (id: string) => entries.findIndex((entry) => entry.id === id)
  return {
    read(space: string, seed: TaskSeed): StoredDraft | null {
      const key = draftDestinationKey(space, seed)
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        if (entries[i].key === key) {
          return entries[i]
        }
      }
      if (seed.project !== undefined && seed.project !== '') {
        for (let i = entries.length - 1; i >= 0; i -= 1) {
          if (entries[i].space === space && entries[i].project === seed.project) {
            return entries[i]
          }
        }
      }
      return null
    },
    readById(id: string): StoredDraft | null {
      const index = findIndexById(id)
      return index === -1 ? null : entries[index]
    },
    save(id: string, space: string, seed: TaskSeed, draft: PlanDraft): void {
      const existing = findIndexById(id)
      if (existing !== -1) {
        entries.splice(existing, 1)
      }
      if (!hasPlanContent(draft, seed)) {
        return
      }
      const key = draftDestinationKey(space, { channel: draft.channel, project: seed.project, assignee: seed.assignee })
      entries.push({ id, space, key, project: seed.project, draft })
      while (entries.length > limit) {
        entries.shift()
      }
    },
    remove(id: string): void {
      const existing = findIndexById(id)
      if (existing !== -1) {
        entries.splice(existing, 1)
      }
    },
  }
}
