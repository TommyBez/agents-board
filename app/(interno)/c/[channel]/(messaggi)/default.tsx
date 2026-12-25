import { FeedStream } from '@/components/t-board/routes/stream-section'

export default function FeedDefault({ params }: Pick<PageProps<'/c/[channel]'>, 'params'>) {
  return <FeedStream feed={params.then(({ channel }) => ({ channel, pages: 1 }))} />
}
