import type { PlanInput } from './web'

export type PlanStep = PlanInput['steps'][number]

export const withoutStep = (steps: PlanStep[], removed: PlanStep) =>
  steps
    .filter((step) => step.key !== removed.key)
    .map((step) => ({ ...step, needs: [...new Set(step.needs.flatMap((id) => (id === removed.key ? removed.needs : id)))] }))
