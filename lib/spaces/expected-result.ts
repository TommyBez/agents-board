import { MAX_TASK_TEXT } from '../board/limits'
import { SpaceRefusalError } from './refusals'

const LABEL = 'risultato'
const SEPARATOR = '\n\nRisultato atteso · '

export const MAX_EXPECTED_LABEL = 240
export const MAX_ASSIGNMENT_INPUT = MAX_TASK_TEXT - SEPARATOR.length

export const assignmentRoom = (text: string, expected: string): number => MAX_ASSIGNMENT_INPUT - text.trim().length - expected.trim().length

export const assignmentText = (text: string, expected: string): string => {
  if (!text.trim() || !expected.trim() || assignmentRoom(text, expected) < 0) {
    throw new SpaceRefusalError('assignment_too_long')
  }
  return text.trim() + SEPARATOR + expected.trim()
}

export const expectedLabel = (expected: string): Record<string, string> => ({ [LABEL]: expected })

export const expectedResult = (root: { text: string; labels: Record<string, string> }): { text: string; inBody: boolean } | null => {
  const label = root.labels[LABEL]
  if (label) {
    return { text: label, inBody: false }
  }
  const start = root.text.lastIndexOf(SEPARATOR)
  return start === -1 ? null : { text: root.text.slice(start + SEPARATOR.length), inBody: true }
}
