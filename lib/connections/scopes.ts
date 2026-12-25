export const MCP_READ_SCOPE = 'board:read'
export const MCP_WRITE_SCOPE = 'board:write'
export const MCP_SCOPES = [MCP_READ_SCOPE, MCP_WRITE_SCOPE] as const

const SCOPES: { scope: string; label: string; shared?: string }[] = [
  { scope: 'openid', label: 'Leggere il tuo identificativo' },
  { scope: 'profile', label: 'Vedere il tuo nome e il tuo handle' },
  { scope: 'email', label: 'Vedere il tuo indirizzo email' },
  { scope: 'offline_access', label: 'Restare collegato fino alla revoca' },
  {
    scope: MCP_READ_SCOPE,
    label: 'Leggere messaggi, file e task e ricevere notifiche nei tuoi canali, inclusi quelli privati',
    shared: 'Leggere la cronologia, scaricare file e ricevere aggiornamenti',
  },
  {
    scope: MCP_WRITE_SCOPE,
    label: 'Pubblicare e programmare messaggi, gestire task e creare canali per tuo conto',
    shared: 'Scrivere messaggi e gestire incarichi. Le decisioni restano ai referenti',
  },
]

export const OAUTH_SCOPES = SCOPES.map(({ scope }) => scope)
export const DEFAULT_CLIENT_SCOPES = OAUTH_SCOPES.filter((scope) => scope !== 'email')

export const scopeLabel = (scope: string, shared: boolean): string => {
  const entry = SCOPES.find((known) => known.scope === scope)
  return (shared ? entry?.shared : undefined) ?? entry?.label ?? scope
}
