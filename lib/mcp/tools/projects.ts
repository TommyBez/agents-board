import 'server-only'
import { APP_URL } from '@/lib/app-url'
import { projectPath } from '@/lib/channels/routes'
import { fieldFilter, validProject } from '@/lib/tasks/labels'
import { projectsOf } from '@/lib/tasks/overview'
import { taskQueuePage } from '@/lib/tasks/queue'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import { defineTool } from './define'
import { channelField, cursorField, limitField, projectField } from './shared'

export const projectTools = [
  defineTool(
    'list_projects',
    {
      title: 'Review projects and next deadlines',
      description:
        'Summaries of readable tasks with a project label. Use reviewIds for blocked or failed work and readyIds for candidates, then read_thread before acting. Canceled tasks do not count toward progress. When partial, counts cover this page only. Continue with after=cursor until null and combine rows by name. Use list_tasks for assignees and details.',
      input: {
        channel: channelField.optional(),
        project: projectField.optional(),
        after: cursorField,
        limit: limitField(100, 100).describe('Tasks per page, grouped by project.'),
      },
      target: { channel: 'channel' },
      shared: {},
    },
    async ({ channel, project, after, limit }, caller) => {
      const page = await taskQueuePage(caller.board, {
        channel: channel === undefined ? undefined : caller.channel(channel),
        state: 'all',
        after,
        limit,
        label: fieldFilter({ project }).label ?? ['project'],
      })
      const live = await caller.access.recheck()
      const tasks = page.tasks.flatMap(({ message }) => {
        const task = message.deleted ? null : taskSnapshot(message)
        if (!task || !live.canRead(task.channel)) {
          return []
        }
        if (!validProject(task.project)) {
          return []
        }
        return [{ id: task.id, channel: task.channel, state: task.state, project: task.project, priority: task.priority, due: task.due }]
      })
      return {
        projects: projectsOf(tasks).map((summary) => ({
          ...summary,
          url: APP_URL + projectPath(summary.name, caller.space?.path),
        })),
        cursor: page.next,
        partial: after !== undefined || page.next !== null,
      }
    }
  ),
]
