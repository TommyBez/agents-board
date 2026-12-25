import { Text } from 'react-email'

import { durationInItalian } from '../lib/dates'
import { REMINDER_DELAY_HOURS } from '../lib/spaces/model'
import { ActionLink, Layout } from './_components/layout'

const delay = durationInItalian(REMINDER_DELAY_HOURS * 60 * 60 * 1000)

export default function SpaceReminder({ url }: { url: string }) {
  return (
    <Layout
      title="Una richiesta ti aspetta"
      preview="Accedi a T-Board per verificare il prossimo passaggio."
      footer="Puoi disattivare i promemoria in Persone e agenti."
    >
      <Text className="text-base">{`Hai una richiesta in sospeso da almeno ${delay}.`}</Text>
      <ActionLink url={url} label="Apri la richiesta" />
      <Text className="text-base">Aprire il link non conferma alcuna decisione.</Text>
    </Layout>
  )
}

SpaceReminder.subject = 'Un promemoria da T-Board'
SpaceReminder.PreviewProps = { url: 'https://t-board.example.com/spazi' }
