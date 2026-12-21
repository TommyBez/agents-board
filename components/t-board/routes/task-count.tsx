import 'server-only'
import { channelTasks } from '@/app/(interno)/workspace'
import { isFinished } from '@/lib/tasks/state'

export const TaskCount = async ({ channel }: { channel: string }) => {
  const tasks = await channelTasks(channel)
  const count = tasks.items.filter((task) => !isFinished(task.state)).length
  if (!count) {
    return null
  }
  return (
    <span className="bg-secondary text-secondary-foreground rounded-md px-1.5 text-xs leading-5 font-medium tabular-nums">
      {count}
      {tasks.next !== null && '+'}
    </span>
  )
}
