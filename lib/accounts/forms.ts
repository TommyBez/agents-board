// A failed action can still have committed a change, such as an invite whose email failed.
export type AccountResult = { ok: true; error?: never; refresh?: never } | { ok: false; error: string; refresh?: true }

export const GENERIC_ERROR = 'Qualcosa è andato storto, riprova.'

export function field(formData: FormData, key: string): string {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}
