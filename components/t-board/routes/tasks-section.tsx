import 'server-only'
import { channelTasks, directory, personalSession, workspaceSession, workspaceTasks } from '@/app/spaces/[space]/workspace'
import { channelTasksPath, personPath, projectPath, projectsPath, workPath } from '@/lib/spaces/routes'
import { taskList } from '@/lib/tasks/queries'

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

const tasksFor = async (space: string, mode: TaskBoardMode) => {
  if (mode.kind === 'person') {
    return await taskList(await workspaceSession(space), { person: mode.actor.handle })
  }
  if (mode.kind === 'channel') {
    return await channelTasks(space, mode.channel)
  }
  return await workspaceTasks(space, mode.kind === 'project' ? mode.project : '')
}

export const TasksSection = async ({ space, mode }: { space: string; mode: TaskBoardMode }) => {
  const [tasks, { member }] = await Promise.all([
    tasksFor(space, mode),
    mode.kind === 'mine' ? personalSession(space) : workspaceSession(space),
  ])
  return <TaskBoard mode={mode} base={baseOf(space, mode)} tasks={tasks} viewer={member.handle} directory={directory(space)} />
}
