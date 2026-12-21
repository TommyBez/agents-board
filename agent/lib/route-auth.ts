import { localDev, vercelOidc } from 'eve/channels/auth'
import type { AuthFn } from 'eve/channels/auth'

const anyVercelOidc = vercelOidc()

const sameDeployment: AuthFn = async (request) => {
  const caller = await anyVercelOidc(request)
  return caller?.principalType === 'runtime' ? caller : null
}

export const appOnly: readonly AuthFn[] = [sameDeployment, localDev()]
