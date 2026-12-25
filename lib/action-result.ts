export type ActionResult =
  | { ok: true; id?: string; warning?: string; notice?: string; unresolvedMentions?: string[]; error?: never }
  | { ok: false; error: string }

export const ACTION_FAILED = 'Operazione non riuscita, riprova.'
