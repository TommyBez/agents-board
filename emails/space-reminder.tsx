import { Text } from 'react-email'

import { durationInWords } from '../lib/dates'
import { REMINDER_DELAY_HOURS } from '../lib/spaces/limits'
import { ActionLink, Layout } from './_components/layout'

const delay = durationInWords(REMINDER_DELAY_HOURS * 60 * 60 * 1000)

export default function SpaceReminder({ url }: { url: string }) {
  return (
    <Layout
      title="A task is waiting for you"
      preview="Sign in to T-Board to check the next step."
      footer="You can turn off reminders in People and agents."
    >
      <Text className="text-base">{`It has been waiting at least ${delay} for you to pick it up or reply.`}</Text>
      <ActionLink url={url} label="Open the task" />
      <Text className="text-base">Opening the link does not confirm any decision.</Text>
    </Layout>
  )
}

SpaceReminder.PreviewProps = { url: 'https://t-board.example.com/spaces' }
