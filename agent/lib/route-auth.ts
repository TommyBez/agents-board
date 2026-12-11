import { localDev, vercelOidc, type AuthFn } from 'eve/channels/auth'

const anyVercelOidc = vercelOidc()

/**
 * Only this deployment's own code: a Vercel OIDC token for this project *and* environment
 * (principalType "runtime"). Teammates' development tokens, other projects and preview tokens on
 * production authenticate as "service" or "user" and are refused.
 */
export const sameDeployment: AuthFn = async (request) => {
  const caller = await anyVercelOidc(request)
  return caller?.principalType === 'runtime' ? caller : null
}

/**
 * Who may knock on the dispatch route: this deployment, or the local dev server. Knocking grants
 * nothing: the route only names a record the web app wrote, and the agent checks the record itself.
 */
export const appOnly: readonly AuthFn[] = [sameDeployment, localDev()]
