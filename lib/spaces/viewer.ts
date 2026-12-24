import type { SessionMember } from '../session'
import type { Side } from './identity'
import type { Space } from './model'

export interface Reader {
  person: { userId: string; handle: string } | null
}

export interface SpaceViewer extends Reader {
  person: Pick<SessionMember, 'userId' | 'handle' | 'firstName'> | null
  preview: boolean
  side: Side
  canManage: boolean
  canConnect: boolean
  canDiscuss: boolean
  welcomed: boolean
  reminders: boolean
}

const CLIENT_PREVIEW: SpaceViewer = {
  person: null,
  preview: true,
  side: 'client',
  canManage: false,
  canConnect: false,
  canDiscuss: false,
  welcomed: false,
  reminders: false,
}

export const spaceViewer = (space: Space, person: SessionMember, preview: boolean): SpaceViewer => {
  if (preview && space.manager) {
    return CLIENT_PREVIEW
  }
  const { side, manager, canConnect, welcomed, reminders } = space
  return {
    person,
    preview: false,
    side,
    canManage: manager,
    canConnect,
    canDiscuss: side === 'team' && person.internal,
    welcomed,
    reminders,
  }
}
