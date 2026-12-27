import type { MessageView, TaskView } from '@vercel/board'

import { sameActor } from '../board/connection'
import { devActor } from './identity'

export const devTaskOf = ({ task }: Pick<MessageView, 'task'>, appPrincipal: string): TaskView | null =>
  task && sameActor(task.for, devActor(appPrincipal)) ? task : null
