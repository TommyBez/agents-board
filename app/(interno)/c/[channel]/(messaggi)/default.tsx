import { FeedStream } from '@/components/t-board/routes/stream-section'

export default function FeedDefault({ params }: { params: Promise<{ channel: string }> }) {
  return <FeedStream feed={params.then(({ channel }) => ({ channel, pages: 1 }))} />
}
