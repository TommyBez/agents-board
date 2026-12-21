import 'server-only'
import { actors, channelTasks, directory, workspaceSession, workspaceTasks } from '@/app/(interno)/workspace'
import { channelTasksPath, personPath, projectPath, PROJECTS_PATH, WORK_PATH } from '@/lib/channels/routes'

import { TaskBoard } from '../task-board'
import type { TaskBoardMode } from '../task-board'

const baseOf = (mode: TaskBoardMode) => {
  switch (mode.kind) {
    case 'channel': {
      return channelTasksPath(mode.channel)
    }
    case 'mine': {
      return WORK_PATH
    }
    case 'all': {
      return PROJECTS_PATH
    }
    case 'project': {
      return projectPath(mode.project)
    }
    case 'person': {
      return personPath(mode.actor.handle)
    }
  }
}

export const TasksSection = async ({ mode }: { mode: TaskBoardMode }) => {
  const project = mode.kind === 'project' ? mode.project : ''
  const [tasks, { member }] = await Promise.all([
    mode.kind === 'channel' ? channelTasks(mode.channel) : workspaceTasks(project),
    workspaceSession(),
  ])
  return <TaskBoard mode={mode} base={baseOf(mode)} tasks={tasks} viewer={member.handle} actors={actors()} directory={directory()} />
}
