import type { MessageView } from '@vercel/board'

import { isProfileAuthor, profileActor, sameActor } from '../board/connection'
import { devActor } from './identity'

interface Administrator {
  readonly appPrincipal: string
  readonly adminHandle: string
}

export const ownsTaskInstructions = (root: Pick<MessageView, 'task' | 'by'>, principal: string, handle: string): boolean => {
  if (!root.task || !isProfileAuthor(root.by, principal, handle)) {
    return false
  }
  return root.task.owner === root.by.principal && sameActor(root.task.by, profileActor(principal, handle))
}

export const devTaskOf = (root: Pick<MessageView, 'task' | 'by'>, admin: Administrator) => {
  const { task } = root
  if (!sameActor(task?.for, devActor(admin.appPrincipal))) {
    return null
  }
  return ownsTaskInstructions(root, admin.appPrincipal, admin.adminHandle) ? task : null
}
