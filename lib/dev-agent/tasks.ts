import type { MessageView } from '@vercel/board'

import { isProfileAuthor, profileActor, sameActor } from '../board/connection'
import { devActor } from './identity'

type TaskRoot = Pick<MessageView, 'task' | 'by'>

export const ownsTaskInstructions = ({ task, by }: TaskRoot, principal: string, handle: string): boolean =>
  isProfileAuthor(by, principal, handle) && task?.owner === by.principal && sameActor(task.by, profileActor(principal, handle))

export const devTaskOf = (root: TaskRoot, { appPrincipal, adminHandle }: { appPrincipal: string; adminHandle: string }) =>
  sameActor(root.task?.for, devActor(appPrincipal)) && ownsTaskInstructions(root, appPrincipal, adminHandle) ? root.task : null
