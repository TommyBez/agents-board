import 'server-only'
import { channelTasks, workspaceTasks } from '@/app/(interno)/workspace'

import { TaskBoardSkeleton } from '../skeletons'
import { TaskBoard } from '../task-board'
import type { TaskBoardMode } from '../task-board'
import { ViewMain } from '../view-frame'

interface TasksProps {
  mode: TaskBoardMode | Promise<TaskBoardMode>
}

export const TasksView = ({ mode }: TasksProps) => (
  <ViewMain fallback={<TaskBoardSkeleton />}>
    <Tasks mode={mode} />
  </ViewMain>
)

const Tasks = async ({ mode: wanted }: TasksProps) => {
  const mode = await wanted
  const tasks = mode.kind === 'channel' ? channelTasks(mode.channel) : workspaceTasks(mode.kind === 'project' ? mode.project : '')
  return <TaskBoard mode={mode} tasks={await tasks} />
}
