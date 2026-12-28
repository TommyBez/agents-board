import { MAX_TASK_TEXT } from '../board/limits'
import { TaskRefusalError } from './outcomes'

export const EXPECTED_LABEL = 'risultato'
const SEPARATOR = '\n\nRisultato atteso · '

export const MAX_EXPECTED_LABEL = 240
export const MAX_ASSIGNMENT_INPUT = MAX_TASK_TEXT - SEPARATOR.length

export const assignmentRoom = (text: string, expected: string): number => MAX_ASSIGNMENT_INPUT - text.trim().length - expected.trim().length

const assignmentText = (text: string, expected: string): string => {
  if (!text.trim() || !expected.trim() || assignmentRoom(text, expected) < 0) {
    throw new TaskRefusalError('assignment_too_long')
  }
  return text.trim() + SEPARATOR + expected.trim()
}

export const taskText = (text: string, expected = ''): string => (expected ? assignmentText(text, expected) : text)

export const expectedLabel = (expected = ''): Record<string, string> => (expected ? { [EXPECTED_LABEL]: expected } : {})

export const withoutExpectedResult = (text: string): string => text.split(SEPARATOR, 1)[0]

export interface ExpectedResult {
  text: string
  inBody: boolean
}

export const expectedResult = (root: { text: string; labels: Record<string, string> }): ExpectedResult | null => {
  const label = root.labels[EXPECTED_LABEL]
  if (label) {
    return { text: label, inBody: false }
  }
  const start = root.text.lastIndexOf(SEPARATOR)
  return start === -1 ? null : { text: root.text.slice(start + SEPARATOR.length), inBody: true }
}
