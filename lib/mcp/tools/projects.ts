import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { APP_URL } from '@/lib/app-url'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { taskFields, validProject } from '@/lib/tasks/fields'
import { projectsOf } from '@/lib/tasks/overview'
import { currentTask, isTaskRoot } from '@/lib/tasks/policy'
import { taskQueuePage } from '@/lib/tasks/queue'
import { projectPath } from '@/lib/workspace'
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
        label: [project ? `project=${project}` : 'project'],
      })
      const { canRead } = await channelAccess(pool, caller.member.userId)
      const tasks = page.tasks.flatMap(({ message }) => {
        const root = currentTask(message)
        if (
          !isTaskRoot(root) ||
          root.deleted ||
          !CHANNEL_PATTERN.test(root.channel) ||
          !canRead(root.channel) ||
          !caller.canRead(root.channel)
        )
          return []
        const fields = taskFields(root.labels)
        if (!validProject(fields.project) || (project && fields.project !== project)) return []
        return [{ id: root.id, channel: root.channel, state: root.task.state, ...fields }]
      })
      return {
        projects: projectsOf(tasks).map((summary) => ({ ...summary, url: APP_URL + projectPath(summary.name) })),
        cursor: page.next,
        partial: Boolean(after || page.next),
      }
    },
  )
}
