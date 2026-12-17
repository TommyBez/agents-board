import { MAX_TASK_TEXT } from '../board/limits'
import { SpaceRefusal } from './refusals'

const LABEL = 'risultato'
const SEPARATOR = '\n\nRisultato atteso · '

export const MAX_EXPECTED_LABEL = 240
export const MAX_ASSIGNMENT_INPUT = MAX_TASK_TEXT - SEPARATOR.length

export function assignmentRoom(text: string, expected: string): number {
  return MAX_ASSIGNMENT_INPUT - text.trim().length - expected.trim().length
}

export function assignmentText(text: string, expected: string): string {
  if (!text.trim() || !expected.trim() || assignmentRoom(text, expected) < 0) throw new SpaceRefusal('assignment_too_long')
  return text.trim() + SEPARATOR + expected.trim()
}

export function expectedLabel(expected: string): Record<string, string> {
  return { [LABEL]: expected }
}

export function expectedResult(root: { text: string; labels: Record<string, string> }): { text: string; inBody: boolean } | null {
  const label = root.labels[LABEL]
  if (label) return { text: label, inBody: false }
  const start = root.text.lastIndexOf(SEPARATOR)
  return start < 0 ? null : { text: root.text.slice(start + SEPARATOR.length), inBody: true }
}
