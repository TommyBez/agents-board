import type { MessageView } from '@vercel/board'
import { ownsTaskInstructions, sameActor } from '../board/connection'
import { devActor } from './identity'

interface Administrator {
  readonly appPrincipal: string
  readonly adminHandle: string
}

export function devTaskOf(root: Pick<MessageView, 'task' | 'by'>, admin: Administrator) {
  const task = root.task
  if (!sameActor(task?.for, devActor(admin.appPrincipal))) return null
  return ownsTaskInstructions(root, admin.appPrincipal, admin.adminHandle) ? task : null
}
