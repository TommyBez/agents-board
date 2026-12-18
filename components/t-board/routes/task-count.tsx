import 'server-only'
import { channelTasks } from '@/app/(interno)/workspace'
import { isFinished } from '@/lib/tasks/state'

export async function TaskCount({ channel }: { channel: string }) {
  const tasks = await channelTasks(channel)
  const count = tasks.items.filter((task) => !isFinished(task.state)).length
  if (!count) return null
  return (
    <span className="rounded-md bg-secondary px-1.5 text-xs leading-5 font-medium text-secondary-foreground tabular-nums">
      {count}
      {tasks.next && '+'}
    </span>
  )
}
