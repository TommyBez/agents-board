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
  return count === 1 ? ' and one other person' : ` and ${count} others`
}

export const audienceLine = (space: Pick<Space, 'id' | 'name'>, readers: readonly Reader[] | null): string => {
  if (readers === null) {
    return isShared(space) ? `Read by Team and ${spaceTitle(space)}` : 'Read by the whole Team'
  }
  const names = readers
    .map(({ firstName, name }) => (readers.filter((other) => other.firstName === firstName).length > 1 ? name : firstName))
    .toSorted((a, b) => a.localeCompare(b, 'en-GB'))
  return `Private · ${names.slice(0, NAMED_READERS).join(', ')}${othersAfter(names.length - NAMED_READERS)}`
}
