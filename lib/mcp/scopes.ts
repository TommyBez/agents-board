import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from './config'

const SCOPE_LABELS: Record<string, string> = {
  openid: 'Leggere il tuo identificativo',
  profile: 'Vedere il tuo nome e il tuo handle',
  email: 'Vedere il tuo indirizzo email',
  offline_access: 'Restare collegato fino alla revoca',
  [MCP_READ_SCOPE]: 'Leggere messaggi, file e task e ricevere notifiche nei tuoi canali, inclusi quelli privati',
  [MCP_WRITE_SCOPE]: 'Pubblicare e programmare messaggi, gestire task e creare canali per tuo conto',
}

export function scopeLabel(scope: string): string {
  return SCOPE_LABELS[scope] ?? scope
}
