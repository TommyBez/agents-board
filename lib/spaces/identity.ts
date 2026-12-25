export const INTERNAL = 'interno'
export const SHARED_PATH = /^s-[a-f0-9]{24}$/u

export const SIDES = ['team', 'client'] as const
export type Side = (typeof SIDES)[number]

export const newSharedPath = (): string => `s-${crypto.randomUUID().replaceAll('-', '').slice(0, 24)}`

export const isShared = (space: string | { id: string }): boolean => (typeof space === 'string' ? space : space.id) !== INTERNAL
