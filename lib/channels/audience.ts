import { isShared } from '../spaces/identity'
import { spaceTitle } from '../spaces/model'
import type { Space } from '../spaces/model'

export interface Reader {
  firstName: string
  name: string
}

const NAMED_READERS = 4

const othersAfter = (count: number): string => {
  if (count <= 0) {
    return ''
  }
  return count === 1 ? ' e un’altra persona' : ` e altri ${count}`
}

export const audienceLine = (space: Pick<Space, 'id' | 'name'>, readers: readonly Reader[] | null): string => {
  if (readers === null) {
    return isShared(space) ? `Lo leggono Team e ${spaceTitle(space)}` : 'Lo legge tutto il Team'
  }
  const names = readers
    .map(({ firstName, name }) => (readers.filter((other) => other.firstName === firstName).length > 1 ? name : firstName))
    .toSorted((a, b) => a.localeCompare(b, 'it'))
  return `Privato · ${names.slice(0, NAMED_READERS).join(', ')}${othersAfter(names.length - NAMED_READERS)}`
}
