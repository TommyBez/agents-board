import { Text } from 'react-email'

import { SIGN_IN_CODE } from '../lib/accounts/credentials'
import { durationInWords } from '../lib/dates'
import { Layout } from './_components/layout'

const duration = durationInWords(SIGN_IN_CODE.expiresInSeconds * 1000)

export default function SignInEmail({ code }: { code: string }) {
  return (
    <Layout
      preview={`Your sign-in code is valid for ${duration}.`}
      title="Your sign-in code"
      footer="If you did not request the code, ignore this email. Do not share the code with anyone, not even with an agent."
    >
      <Text className="my-5 rounded-xl bg-[#edf0ff] py-5 text-center font-mono text-3xl font-bold tracking-[5px] text-[#243da4]">
        {code}
      </Text>
      <Text className="text-base">
        It expires in {duration}. You can use it only once. If you requested more than one, use the most recent.
      </Text>
    </Layout>
  )
}

SignInEmail.PreviewProps = { code: '028416' }
