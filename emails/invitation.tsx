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
      title={`An invitation to ${space}`}
      preview={`You are joining ${space} as ${side}.`}
      footer="Personal invitation. Do not share the code, not even with an agent. If you were not expecting it, ignore this email."
    >
      <Text className="text-base wrap-anywhere [word-break:break-word]">
        <strong>{inviter}</strong> invites you to <strong>{space}</strong> as <strong>{side}</strong>.
      </Text>
      <Text className="text-base wrap-anywhere [word-break:break-word]">{purpose}</Text>
      <Text className="text-base">Open the invitation by {expires} (Italian time). You will receive a code at this address.</Text>
      <ActionLink url={url} label="View invitation" />
    </Layout>
  )
}

InvitationEmail.PreviewProps = {
  inviter: 'Giulia Mori',
  space: 'Aurora',
  side: 'Client',
  purpose: 'Here we review the copy together before publishing.',
  expires: '23 December 2026, 10:30',
  url: 'https://t-board.example.com/invite?token=example',
} satisfies InvitationProps
