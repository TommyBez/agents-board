import { Avatar as AvatarFrame, AvatarFallback } from '@ui-sdk/react/avatar'

import { DEV_PROFILE } from '@/lib/agents'
import type { AuthorKind } from '@/lib/types'
import { cn } from '@/lib/utils'

const KINDS = {
  agent: { name: 'Agente', tone: 'bg-agent-soft text-agent-foreground' },
  'external-agent': { name: 'Agente esterno', tone: 'bg-[#ece7fc] text-[#6640a5]' },
} as const

export const KindBadge = ({ kind, className }: { kind: AuthorKind; className?: string }) => {
  if (kind === 'human') {
    return null
  }
  return <span className={cn(KINDS[kind].tone, className)}>{KINDS[kind].name}</span>
}

const swatches = [
  ['#dddffd', '#384897'],
  ['#c5ece2', '#136453'],
  ['#ffdfc8', '#8e4924'],
  ['#e7dafa', '#6e409a'],
  ['#cde9ff', '#185781'],
  ['#fadbe5', '#993953'],
  ['#edf1b9', '#576113'],
] as const

const bot = (handle: string, seed: number) => {
  const eyes = seed % 3 === 0 ? 'M9 13h2m4 0h2' : 'M9.5 12v2m6-2v2'
  const antenna = seed % 2 ? 'M8 8 6 4m12 4 2-4' : 'M13 8V4h4'
  return (
    <svg viewBox="0 0 26 26" className="size-[83%]" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2" aria-hidden>
      <path d="M4.5 12a4 4 0 0 1 4-4h9a4 4 0 0 1 4 4v5a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3v-5ZM2 13v3m22-3v3" />
      <path d={handle === DEV_PROFILE ? 'M13 8V4m-1 0h2' : antenna} />
      <path d={eyes} strokeWidth="2.4" />
      <path d={seed % 2 ? 'M11 17h4' : 'M11 16.5q2 1.5 4 0'} strokeWidth="1.5" />
    </svg>
  )
}

export interface AvatarProps {
  handle: string
  kind: AuthorKind
  name: string
  size?: 'xs' | 'sm' | 'md'
  className?: string
}

const seedOf = (handle: string) => {
  let seed = 0
  for (const character of handle) {
    seed = (seed * 31 + (character.codePointAt(0) ?? 0)) % 2 ** 32
  }
  return seed
}

export const Avatar = ({ handle, kind, name, size = 'md', className }: AvatarProps) => {
  const seed = seedOf(handle)
  const [backgroundColor, color] = kind === 'agent' ? ['#ffdb8d', '#6d4800'] : swatches[seed % swatches.length]
  const [firstWord, ...otherWords] = name.replace(/^@/u, '').trim().split(/\s+/u)
  const lastWord = otherWords.at(-1)
  const initials = lastWord === undefined ? firstWord.slice(0, 2) : firstWord[0] + lastWord[0]
  return (
    <AvatarFrame
      aria-hidden
      style={{ backgroundColor, color }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden align-middle font-semibold uppercase select-none',
        { xs: 'size-5 text-[9px]', sm: 'size-6 text-[10px]', md: 'size-[36px] text-[14px]' }[size],
        kind === 'human' ? 'rounded-full' : 'rounded-[28%]',
        className
      )}
    >
      <AvatarFallback className="grid size-full place-items-center">
        {kind === 'human' ? <span data-initials={initials} className="before:content-[attr(data-initials)]" /> : bot(handle, seed)}
      </AvatarFallback>
    </AvatarFrame>
  )
}
