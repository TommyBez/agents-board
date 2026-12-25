import { TasksView } from '@/components/t-board/routes/tasks-section'

export default function ChannelTasksLayout({ params, children }: LayoutProps<'/c/[channel]/task'>) {
  return (
    <>
      <TasksView mode={params.then(({ channel }) => ({ kind: 'channel', channel }))} />
      {children}
    </>
  )
}
