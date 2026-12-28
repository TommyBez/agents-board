import { Text } from 'react-email'

import { ActionLink, Layout } from './_components/layout'

export interface InvitationProps {
  inviter: string
  space: string
  side: string
  purpose: string
  expires: string
  url: string
}

export default function InvitationEmail({ inviter, space, side, purpose, expires, url }: InvitationProps) {
  return (
    <Layout
      title={`Un invito in ${space}`}
      preview={`Entri in ${space} come ${side}.`}
      footer="Invito personale. Non condividere il codice, nemmeno con un agente. Se non lo aspettavi, ignora questa email."
    >
      <Text className="text-base wrap-anywhere [word-break:break-word]">
        <strong>{inviter}</strong> ti invita in <strong>{space}</strong> come <strong>{side}</strong>.
      </Text>
      <Text className="text-base wrap-anywhere [word-break:break-word]">{purpose}</Text>
      <Text className="text-base">Apri l’invito entro il {expires} (ora italiana). Riceverai un codice a questo indirizzo.</Text>
      <ActionLink url={url} label="Vedi l’invito" />
    </Layout>
  )
}

InvitationEmail.PreviewProps = {
  inviter: 'Giulia Mori',
  space: 'Aurora',
  side: 'Cliente',
  purpose: 'Qui rivediamo insieme i testi prima della pubblicazione.',
  expires: '23 dicembre 2026, 10:30',
  url: 'https://t-board.example.com/invite?token=example',
} satisfies InvitationProps
