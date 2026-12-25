import { Text } from 'react-email'

import { ActionLink, Layout } from './_components/layout'

export default function AdminAccessEmail({ url, expires }: { url: string; expires: string }) {
  return (
    <Layout
      preview="Conferma l’indirizzo per configurare il primo accesso."
      title="Crea l’account amministratore"
      footer="Se non hai richiesto questo accesso, ignora il messaggio. Non inoltrare il link."
    >
      <Text className="text-base">Riceverai il codice di accesso a questo indirizzo.</Text>
      <Text className="text-base">Link monouso valido fino al {expires} (ora italiana).</Text>
      <ActionLink url={url} label="Configura T-Board" />
    </Layout>
  )
}

AdminAccessEmail.subject = 'Accesso amministratore a T-Board'
AdminAccessEmail.PreviewProps = { url: 'https://t-board.example.com/sign-up?invite=example', expires: '16 dicembre 2026, 11:30' }
