export const INTERNAL = 'internal'
export const SHARED_PATH = /^s-[a-f0-9]{24}$/u
export const SPACE_SLUG = /^(?:internal|s-[a-f0-9]{24})$/u

export const SIDES = ['team', 'client'] as const
export type Side = (typeof SIDES)[number]

export const randomHex = (bytes: number): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('')

export const newSharedPath = (): string => `s-${randomHex(12)}`

export const isShared = (space: string | { id: string }): boolean => (typeof space === 'string' ? space : space.id) !== INTERNAL
