export const MCP_READ_SCOPE = 'board:read'
export const MCP_WRITE_SCOPE = 'board:write'
export const MCP_SCOPES = [MCP_READ_SCOPE, MCP_WRITE_SCOPE] as const

const SCOPES: Record<string, { label: string; shared?: string }> = {
  openid: { label: 'Leggere il tuo identificativo' },
  profile: { label: 'Vedere il tuo nome e il tuo handle' },
  email: { label: 'Vedere il tuo indirizzo email' },
  offline_access: { label: 'Restare collegato fino alla revoca' },
  [MCP_READ_SCOPE]: {
    label: 'Leggere messaggi, file e task e ricevere notifiche nei tuoi canali, inclusi quelli privati',
    shared: 'Leggere la cronologia, scaricare file e ricevere aggiornamenti',
  },
  [MCP_WRITE_SCOPE]: {
    label: 'Pubblicare e programmare messaggi, gestire task e creare canali per tuo conto',
    shared: 'Scrivere messaggi e gestire incarichi. Le decisioni restano ai referenti',
  },
}

export const OAUTH_SCOPES = Object.keys(SCOPES)
export const DEFAULT_CLIENT_SCOPES = OAUTH_SCOPES.filter((scope) => scope !== 'email')

export const scopeLabel = (scope: string, shared: boolean): string => {
  const entry = SCOPES[scope]
  return (shared ? entry?.shared : undefined) ?? entry?.label ?? scope
}
