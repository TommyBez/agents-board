import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { ensure } from '@/lib/refusals'

export const RESULT_LABEL = 'risultato'
const SEPARATOR = '\n\nRisultato atteso · '

export const MAX_EXPECTED_LABEL = 240
export const MAX_ASSIGNMENT_INPUT = MAX_TASK_TEXT - SEPARATOR.length

export const assignmentRoom = (text: string, expected: string): number => MAX_ASSIGNMENT_INPUT - text.trim().length - expected.trim().length

export const assignmentText = (text: string, expected: string): string => {
  ensure(text !== '' && expected !== '' && assignmentRoom(text, expected) >= 0, 'assignment_too_long')
  return text + SEPARATOR + expected
}

export const expectedResult = ({ text, labels }: { text: string; labels: Record<string, string> }): string | undefined =>
  labels[RESULT_LABEL] || text.split(SEPARATOR).slice(1).at(-1)
