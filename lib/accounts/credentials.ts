export const EMAIL_MAX_LENGTH = 254
export const PASSWORD_LIMITS = { minLength: 8, maxLength: 128 } as const

export const WRONG_CREDENTIALS = 'Email o password non corrette.'
export const ACCOUNT_SUSPENDED = { code: 'ACCOUNT_SUSPENDED', message: 'Il tuo account è sospeso. Per informazioni contatta l’amministratore della bacheca.' } as const
export const INVITE_REQUIRED = { code: 'INVITE_REQUIRED', message: 'Serve un invito valido per questo indirizzo email.' } as const

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function isValidEmail(email: string): boolean {
  return email.length <= EMAIL_MAX_LENGTH && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}
