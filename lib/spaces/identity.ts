export const INTERNAL = 'interno'
export const SHARED_PATH = /^s-[a-f0-9]{24}$/u

export const SIDES = ['team', 'client'] as const
export type Side = (typeof SIDES)[number]

export const newSharedPath = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return `s-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

export const isShared = (space: string | { id: string }): boolean => (typeof space === 'string' ? space : space.id) !== INTERNAL
