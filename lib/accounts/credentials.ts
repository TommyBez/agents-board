export const EMAIL_MAX_LENGTH = 254
export const SIGN_IN_CODE = { length: 6, expiresInSeconds: 300, attempts: 3, resendInSeconds: 30 } as const

export const ACCOUNT_SUSPENDED = {
  code: 'ACCOUNT_SUSPENDED',
  message: 'Your account is suspended. For more information, contact the T-Board admin.',
} as const
export const INVITE_REQUIRED = { code: 'INVITE_REQUIRED', message: 'A valid invitation is required for this email address.' } as const
export const EMAIL_UNAVAILABLE = { code: 'EMAIL_UNAVAILABLE', message: 'Email service unavailable.' } as const

export const normalizeEmail = (email: string): string => email.trim().toLowerCase()

export const isValidEmail = (email: string): boolean => email.length <= EMAIL_MAX_LENGTH && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)
