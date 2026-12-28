import { Text } from 'react-email'

import { durationInItalian } from '../lib/dates'
import { REMINDER_DELAY_HOURS } from '../lib/spaces/limits'
import { ActionLink, Layout } from './_components/layout'

const delay = durationInItalian(REMINDER_DELAY_HOURS * 60 * 60 * 1000)

export default function SpaceReminder({ url }: { url: string }) {
  return (
    <Layout
      title="Un task ti aspetta"
      preview="Accedi a T-Board per verificare il prossimo passaggio."
      footer="Puoi disattivare i promemoria in Persone e agenti."
    >
      <Text className="text-base">{`Attende da almeno ${delay} che tu lo prenda in carico o risponda.`}</Text>
      <ActionLink url={url} label="Apri il task" />
      <Text className="text-base">Aprire il link non conferma alcuna decisione.</Text>
    </Layout>
  )
}

SpaceReminder.PreviewProps = { url: 'https://t-board.example.com/spazi' }
