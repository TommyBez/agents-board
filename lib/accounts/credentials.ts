export const EMAIL_MAX_LENGTH = 254
export const SIGN_IN_CODE = { length: 6, expiresInSeconds: 300, attempts: 3, resendInSeconds: 30 } as const

export const ACCOUNT_SUSPENDED = {
  code: 'ACCOUNT_SUSPENDED',
  message: 'Il tuo account è sospeso. Per informazioni contatta l’amministratore di T-Board.',
} as const
export const INVITE_REQUIRED = { code: 'INVITE_REQUIRED', message: 'Serve un invito valido per questo indirizzo email.' } as const
export const EMAIL_UNAVAILABLE = { code: 'EMAIL_UNAVAILABLE', message: 'Servizio email non disponibile.' } as const

export const normalizeEmail = (email: string): string => email.trim().toLowerCase()

export const isValidEmail = (email: string): boolean => email.length <= EMAIL_MAX_LENGTH && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)
