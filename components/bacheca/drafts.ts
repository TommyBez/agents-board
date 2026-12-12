import type { PlanStep } from '@/lib/tasks/fields'

export interface Draft {
  text: string
  files: File[]
  at: string | null
  every: '' | '1d' | '7d'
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
