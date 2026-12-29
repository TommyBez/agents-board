import type { AsOptions, Board, ProfileOption } from '@vercel/board'
import { CAN_MAX } from '@vercel/board/access'

type Permissions = Extract<Exclude<NonNullable<AsOptions['can']>, string>, readonly unknown[]>

export const read: Permissions = ['read']
export const write: Permissions = ['read', 'post', 'react', 'label']

const { length: EMPTY_LENGTH } = '*='

export const permissionGroups = function* permissionGroups(paths: Iterable<string>, permissions: Permissions) {
  const overhead = 2 + permissions.join(',').length
  let length = EMPTY_LENGTH
  let can: Record<string, Permissions> = { '*': [] }
  for (const path of paths) {
    if (length + path.length + overhead > CAN_MAX) {
      yield can
      can = { '*': [] }
      length = EMPTY_LENGTH
    }
    can[path] = permissions
    length += path.length + overhead
  }
  yield can
}

export const writeIn = (board: Board, profile: ProfileOption, channel: string) => board.as(profile, { can: { '*': [], [channel]: write } })
