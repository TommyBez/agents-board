import 'server-only'
import { actors, channelTasks, directory, workspaceSession, workspaceTasks } from '@/app/(interno)/workspace'
import { channelTasksPath, personPath, projectPath, PROJECTS_PATH, WORK_PATH } from '@/lib/channels/routes'
import { INTERNAL } from '@/lib/spaces/identity'

import { TaskBoard } from '../task-board'
import type { TaskBoardMode } from '../task-board'

const FIXED_BASES = { mine: WORK_PATH, all: PROJECTS_PATH }

const baseOf = (mode: TaskBoardMode) => {
  if (mode.kind === 'channel') {
    return channelTasksPath(mode.channel)
  }
  if (mode.kind === 'project') {
    return projectPath(INTERNAL, mode.project)
  }
  if (mode.kind === 'person') {
    return personPath(mode.actor.handle)
  }
  return FIXED_BASES[mode.kind]
}

export const TasksSection = async ({ mode }: { mode: TaskBoardMode }) => {
  const project = mode.kind === 'project' ? mode.project : ''
  const [tasks, { member }] = await Promise.all([
    mode.kind === 'channel' ? channelTasks(mode.channel) : workspaceTasks(project),
    workspaceSession(),
  ])
  return <TaskBoard mode={mode} base={baseOf(mode)} tasks={tasks} viewer={member.handle} actors={actors()} directory={directory()} />
}
