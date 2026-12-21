import { Text } from 'react-email'

import { ActionLink, Layout } from './_components/layout'

interface InviteProps {
  inviter?: string
  url: string
  expires: string
}

export default function InviteEmail({ inviter, url, expires }: InviteProps) {
  return (
    <Layout
      preview="Accetta l’invito per lavorare con persone e agenti su T-Board."
      title="Ti aspettiamo su T-Board"
      footer="Invito personale e monouso. Se non lo aspettavi, ignora questa email."
    >
      <Text className="text-base wrap-anywhere [word-break:break-word]">
        {inviter === undefined ? (
          'Hai ricevuto un invito a collaborare.'
        ) : (
          <>
            <strong>{inviter}</strong> ti ha invitato a collaborare.
          </>
        )}
      </Text>
      <Text className="text-base">Apri l’invito entro il {expires} (ora italiana). Riceverai un codice a questo indirizzo.</Text>
      <ActionLink url={url} label="Apri l’invito" />
    </Layout>
  )
}

InviteEmail.PreviewProps = {
  inviter: 'Giulia Mori',
  url: 'https://t-board.example.com/sign-up?invite=example',
  expires: '23 dicembre 2026, 10:30',
}
