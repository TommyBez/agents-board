import type { MessageView, TaskView } from '@vercel/board'

import { isDevActorId } from '../agents'
import { sameActor } from '../board/connection'
import { AWAITING_APPROVAL } from '../tasks/state'
import { devActor } from './identity'

export const devTaskOf = ({ task }: Pick<MessageView, 'task'>, appPrincipal: string): TaskView | null =>
  task && sameActor(task.for, devActor(appPrincipal)) ? task : null

export const awaitsAnswer = ({ task }: Pick<MessageView, 'task'>): boolean =>
  isDevActorId(task?.for) && task?.state === 'blocked' && task.blocked?.kind !== AWAITING_APPROVAL
