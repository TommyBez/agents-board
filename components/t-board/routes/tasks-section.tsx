import 'server-only'
import { Suspense } from 'react'

import { channelTasks, workspaceTasks } from '@/app/(interno)/workspace'

import { TaskBoardSkeleton } from '../skeletons'
import { TaskBoard } from '../task-board'
import type { TaskBoardMode } from '../task-board'
import { ViewMain } from '../view-frame'

interface TasksProps {
  mode: TaskBoardMode | Promise<TaskBoardMode>
}

export const TasksView = ({ mode }: TasksProps) => (
  <ViewMain>
    <Suspense fallback={<TaskBoardSkeleton />}>
      <Tasks mode={mode} />
    </Suspense>
  </ViewMain>
)

const Tasks = async ({ mode: wanted }: TasksProps) => {
  const mode = await wanted
  const tasks = mode.kind === 'channel' ? channelTasks(mode.channel) : workspaceTasks(mode.kind === 'project' ? mode.project : '')
  return <TaskBoard mode={mode} tasks={await tasks} />
}
