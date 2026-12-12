import type { Repeat } from '@/lib/messages/repeats'
import type { PlanStep } from '@/lib/tasks/web'

export interface Draft {
  text: string
  files: File[]
  at: string | null
  every: '' | Repeat
  noSync: boolean
  clientId?: string
  destination?: string
}

export const emptyDraft: Draft = { text: '', files: [], at: null, every: '', noSync: false }

// Keep unfinished work (including File objects) across client-side navigation in
// this tab. Never put private-channel content or attachments in persistent storage.
const drafts = new Map<string, Draft>()

export function readDraft(key: string) {
  return drafts.get(key) ?? emptyDraft
}

export function saveDraft(key: string, value: Draft) {
  drafts.delete(key)
  if (value.text || value.files.length || value.at || value.noSync) drafts.set(key, value)
  if (drafts.size > 24) drafts.delete(drafts.keys().next().value!)
}

export interface PlanDraft {
  channel: string
  steps: PlanStep[]
  active: number
  clientId?: string
}

const plans = new Map<string, PlanDraft>()

export function readPlanDraft(key: string) {
  return plans.get(key)
}

export function savePlanDraft(key: string, value?: PlanDraft) {
  plans.delete(key)
  if (value) plans.set(key, value)
  if (plans.size > 24) plans.delete(plans.keys().next().value!)
}

export function clearDrafts() {
  drafts.clear()
  plans.clear()
}

// Cutting a step out of a chain must not release downstream work early.
export function withoutStep(steps: PlanStep[], removed: PlanStep) {
  return steps
    .filter((step) => step.key !== removed.key)
    .map((step) => {
      if (!step.needs.includes(removed.key)) return step
      const needs = step.needs.flatMap((id) => (id === removed.key ? removed.needs : [id]))
      return { ...step, needs: [...new Set(needs)] }
    })
}
