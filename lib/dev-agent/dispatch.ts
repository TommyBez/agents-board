import 'server-only'
import { getVercelOidcToken } from '@vercel/oidc'

// Tells the developer agent (agent/, served under /eve/v1/*) that the administrator wrote a message
// or that a task may be ready for it. The agent re-reads the board and checks authorship itself:
// this only says where to look. Callers check the session's admin role before calling.
export type DevAgentDispatch = { kind: 'message'; id: string } | { kind: 'task'; id: string } | { kind: 'sweep' }

const TIMEOUT_MS = 30_000

// On Vercel the deployment's own URL, so the call never leaves this deployment (never a Host header);
// locally the dev server, which proxies /eve/v1/* to the agent.
function agentOrigin(): string {
  return process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : `http://localhost:${process.env.PORT ?? 3000}`
}

async function authHeaders(): Promise<Record<string, string>> {
  if (!process.env.VERCEL) return {} // localDev() on the agent accepts loopback calls on a dev server
  const token = await getVercelOidcToken()
  // Bearer for the agent's route auth; the trusted-OIDC header passes Deployment Protection.
  return { authorization: `Bearer ${token}`, 'x-vercel-trusted-oidc-idp-token': token }
}

/** Never throws: a failed dispatch only means the agent doesn't start (the ready-task sweep retries tasks). */
export async function dispatchToDevAgent(dispatch: DevAgentDispatch): Promise<void> {
  try {
    const headers = await authHeaders()
    const response = await fetch(`${agentOrigin()}/eve/v1/bacheca/dispatch`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(dispatch),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'manual',
      cache: 'no-store',
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      console.warn(`[bacheca] dev agent dispatch ${dispatch.kind} answered ${response.status}: ${detail.slice(0, 300)}`)
    }
  } catch (error) {
    console.warn(`[bacheca] dev agent dispatch ${dispatch.kind} failed:`, error instanceof Error ? error.message : error)
  }
}
