import { Text } from 'react-email'

import { ActionLink, Layout } from './_components/layout'

export default function AdminAccessEmail({ url, expires }: { url: string; expires: string }) {
  return (
    <Layout
      preview="Confirm this address to set up first access."
      title="Create the admin account"
      footer="If you did not request this access, ignore this message. Do not forward the link."
    >
      <Text className="text-base">You will receive the sign-in code at this address.</Text>
      <Text className="text-base">One-time link valid until {expires} (Italian time).</Text>
      <ActionLink url={url} label="Set up T-Board" />
    </Layout>
  )
}

AdminAccessEmail.PreviewProps = { url: 'https://t-board.example.com/invite?token=example', expires: '16 December 2026, 11:30' }
