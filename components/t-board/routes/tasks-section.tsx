import 'server-only'
import { actors, channelTasks, directory, personalSession, workspaceSession, workspaceTasks } from '@/app/spazi/[space]/workspace'
import { channelTasksPath, personPath, projectPath, projectsPath, workPath } from '@/lib/spaces/routes'

import { TaskBoard } from '../task-board'
import type { TaskBoardMode } from '../task-board'

const baseOf = (space: string, mode: TaskBoardMode) => {
  if (mode.kind === 'channel') {
    return channelTasksPath(space, mode.channel)
  }
  if (mode.kind === 'project') {
    return projectPath(space, mode.project)
  }
  if (mode.kind === 'person') {
    return personPath(space, mode.actor.handle)
  }
  return mode.kind === 'mine' ? workPath(space) : projectsPath(space)
}

export const TasksSection = async ({ space, mode }: { space: string; mode: TaskBoardMode }) => {
  const project = mode.kind === 'project' ? mode.project : ''
  const [tasks, { member, preview }] = await Promise.all([
    mode.kind === 'channel' ? channelTasks(space, mode.channel) : workspaceTasks(space, project),
    mode.kind === 'mine' ? personalSession(space) : workspaceSession(space),
  ])
  return (
    <TaskBoard
      mode={mode}
      base={baseOf(space, mode)}
      tasks={tasks}
      viewer={member.handle}
      readOnly={preview}
      actors={actors(space)}
      directory={directory(space)}
    />
  )
}
