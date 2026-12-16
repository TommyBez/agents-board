import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { APP_URL } from '@/lib/app-url'
import { fieldFilter, validProject } from '@/lib/tasks/labels'
import { projectsOf } from '@/lib/tasks/overview'
import { taskQueuePage } from '@/lib/tasks/queue'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import { spacePath } from '@/lib/spaces/model'
import { projectPath } from '@/lib/channels/routes'
import { defineTool } from './define'
import { channelField, cursorField, limitField, projectField } from './shared'

export function registerProjectTools(server: McpServer) {
  defineTool(
    server,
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
    },
    async ({ channel, project, after, limit }, caller) => {
      const page = await taskQueuePage(caller.board, {
        channel: channel ? caller.channel(channel) : undefined,
        state: 'all',
        after,
        limit,
        label: fieldFilter({ project }).label ?? ['project'],
      })
      const live = await caller.access.recheck()
      const tasks = page.tasks.flatMap(({ message }) => {
        const task = message.deleted ? null : taskSnapshot(message)
        if (!task || !live.canRead(task.channel)) return []
        if (!validProject(task.project) || (project && task.project !== project)) return []
        return [{ id: task.id, channel: task.channel, state: task.state, project: task.project, priority: task.priority, due: task.due }]
      })
      return {
        projects: projectsOf(tasks).map((summary) => ({
          ...summary,
          url:
            APP_URL + (caller.space ? spacePath(caller.space.path) + '?progetto=' + encodeURIComponent(summary.name) : projectPath(summary.name)),
        })),
        cursor: page.next,
        partial: Boolean(after || page.next),
      }
    },
  )
}
