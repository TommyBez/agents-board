import type { TaskFields } from './labels'

export interface PlanStep extends TaskFields {
  key: string
  text: string
  expected: string
  assignee: string | null
  needs: string[]
}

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
