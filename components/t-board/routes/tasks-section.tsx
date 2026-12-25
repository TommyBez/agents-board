import 'server-only'
import { channelTasks, workspaceTasks } from '@/app/(interno)/workspace'

import { TaskBoardSkeleton } from '../skeletons'
import { TaskBoard } from '../task-board'
import type { TaskBoardMode } from '../task-board'
import { ViewMain } from '../view-frame'

export const TasksView = ({ mode: wanted }: { mode: TaskBoardMode | Promise<TaskBoardMode> }) => (
  <ViewMain fallback={<TaskBoardSkeleton />}>
    {Promise.resolve(wanted).then(async (mode) => {
      const tasks = mode.kind === 'channel' ? channelTasks(mode.channel) : workspaceTasks(mode.kind === 'project' ? mode.project : '')
      return <TaskBoard mode={mode} tasks={await tasks} />
    })}
  </ViewMain>
)
