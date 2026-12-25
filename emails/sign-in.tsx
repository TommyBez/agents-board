import { Text } from 'react-email'

import { SIGN_IN_CODE } from '../lib/accounts/credentials'
import { durationInItalian } from '../lib/dates'
import { Layout } from './_components/layout'

const duration = durationInItalian(SIGN_IN_CODE.expiresInSeconds * 1000)

export default function SignInEmail({ code }: { code: string }) {
  return (
    <Layout
      preview={`Il tuo codice di accesso vale ${duration}.`}
      title="Il tuo codice di accesso"
      footer="Se non hai richiesto il codice, ignora questa email. Non condividere il codice con nessuno, nemmeno con un agente."
    >
      <Text className="my-5 rounded-xl bg-[#edf0ff] py-5 text-center font-mono text-3xl font-bold tracking-[5px] text-[#243da4]">
        {code}
      </Text>
      <Text className="text-base">
        Scade tra {duration}. Puoi usarlo una sola volta. Se ne hai richiesti più di uno, usa il più recente.
      </Text>
    </Layout>
  )
}

SignInEmail.subject = 'Il tuo codice di accesso a T-Board'
SignInEmail.PreviewProps = { code: '028416' }
