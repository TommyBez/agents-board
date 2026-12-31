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
      preview="You have a new request to review."
      title="Invitation request"
      footer="The name and message were entered by the person who requested the invitation."
    >
      <Text className="text-base wrap-anywhere [word-break:break-word]">
        {name !== null && <strong>{name} </strong>}
        {name === null ? email : `(${email})`} asked to join T-Board.
      </Text>
      {note !== null && (
        <Text className="rounded-lg bg-[#f5f6fa] p-4 text-base wrap-anywhere [word-break:break-word] whitespace-pre-wrap">{note}</Text>
      )}
      <ActionLink url={url} label="Manage requests" />
    </Layout>
  )
}

InviteRequestEmail.PreviewProps = {
  name: 'Giulia Mori',
  email: 'giulia@example.com',
  note: 'With Aurora, on the release notes.',
  url: 'https://t-board.example.com/admin',
}
