import { Text } from 'react-email'

import { ActionLink, Layout } from './_components/layout'

interface SpaceInviteProps {
  canConnect: boolean
  inviter: string
  space: string
  purpose: string
  expires: string
  url: string
}

export default function SpaceInviteEmail({ inviter, space, purpose, expires, url, canConnect }: SpaceInviteProps) {
  return (
    <Layout
      title="Un invito a collaborare"
      preview="Scopri chi ti aspetta nello spazio condiviso su T-Board."
      footer="Invito personale. Non condividere il codice, nemmeno con un agente."
    >
      <Text className="text-base wrap-anywhere [word-break:break-word]">
        <strong>{inviter}</strong> ti invita nello spazio condiviso <strong>{space}</strong>.
      </Text>
      <Text className="text-base wrap-anywhere [word-break:break-word]">{purpose}</Text>
      <Text className="text-base">
        Puoi scrivere di persona{canConnect ? ' o con un agente autorizzato' : ''}. La cronologia è visibile a tutti i partecipanti.
      </Text>
      <Text className="text-base">Apri l’invito entro il {expires} (ora italiana). Riceverai un codice a questo indirizzo.</Text>
      <ActionLink url={url} label="Vedi l’invito" />
    </Layout>
  )
}

SpaceInviteEmail.subject = 'Un invito a collaborare su T-Board'
SpaceInviteEmail.PreviewProps = {
  canConnect: true,
  inviter: 'Tommaso Mori',
  space: 'Aurora',
  purpose: 'Qui rivediamo insieme i testi prima della pubblicazione.',
  expires: '23 dicembre 2026, 10:30',
  url: 'https://t-board.example.com/sign-up?invite=example',
} satisfies SpaceInviteProps
