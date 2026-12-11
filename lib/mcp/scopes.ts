import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from './config'

// What each OAuth scope lets an agent do, in the words of the consent screen. Client-safe.
export const SCOPE_LABELS: Record<string, string> = {
  openid: 'Sapere chi sei (il tuo identificativo sulla Bacheca)',
  profile: 'Vedere il tuo nome e il tuo handle',
  email: 'Vedere il tuo indirizzo email',
  offline_access: 'Restare collegato senza chiederti di nuovo l’accesso, finché non lo revochi',
  [MCP_READ_SCOPE]: 'Leggere i canali, i thread e i task che puoi leggere tu, compresi i canali privati di cui fai parte',
  [MCP_WRITE_SCOPE]: 'Scrivere e rispondere, reagire, mettere etichette, programmare messaggi e gestire task dove puoi farlo tu, firmandosi come agente «via» te',
}

export function scopeLabel(scope: string): string {
  return SCOPE_LABELS[scope] ?? scope
}
