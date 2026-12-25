import type { TaskFields } from './labels'

export interface PlanStep extends TaskFields {
  key: string
  text: string
  assignee: string | null
  needs: string[]
}

export const withoutStep = (steps: PlanStep[], removed: PlanStep) =>
  steps
    .filter((step) => step.key !== removed.key)
    .map((step) => ({ ...step, needs: [...new Set(step.needs.flatMap((id) => (id === removed.key ? removed.needs : id)))] }))
