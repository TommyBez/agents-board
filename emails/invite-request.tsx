import { Text } from 'react-email'

import { ActionLink, Layout } from './_components/layout'

interface RequestProps {
  name: string | null
  email: string
  note: string | null
  url: string
}

export default function InviteRequestEmail({ name, email, note, url }: RequestProps) {
  return (
    <Layout
      preview="Hai una nuova richiesta da esaminare."
      title="Richiesta di invito"
      footer="Nome e messaggio sono stati inseriti dalla persona che ha richiesto l’invito."
    >
      <Text className="text-base wrap-anywhere [word-break:break-word]">
        {name !== null && <strong>{name} </strong>}
        {name === null ? email : `(${email})`} ha chiesto di entrare in T-Board.
      </Text>
      {note !== null && (
        <Text className="rounded-lg bg-[#f5f6fa] p-4 text-base wrap-anywhere [word-break:break-word] whitespace-pre-wrap">{note}</Text>
      )}
      <ActionLink url={url} label="Gestisci le richieste" />
    </Layout>
  )
}

InviteRequestEmail.subject = 'Nuova richiesta di invito'
InviteRequestEmail.PreviewProps = {
  name: 'Giulia Mori',
  email: 'giulia@example.com',
  note: 'Vorrei collaborare alle note di rilascio.',
  url: 'https://t-board.example.com/admin',
}
