import { FeedStream } from '@/components/t-board/routes/stream-section'

export default function FeedDefault({ params }: { params: Promise<{ space: string; channel: string }> }) {
  return <FeedStream feed={params.then(({ space, channel }) => ({ space, channel, pages: 1 }))} />
}
