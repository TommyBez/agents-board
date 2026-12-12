'use client'

import { use } from 'react'
import { Avatar, AvatarFallback } from '@ui-sdk/react/avatar'
import { DEV_PROFILE } from '@/lib/agents'
import { cn } from '@/lib/utils'
import type { AuthorKind } from '@/lib/types'
import { WorkspaceDirectory } from './workspace-data'

export function useActor(handle: string) {
  return use(WorkspaceDirectory)?.byHandle.get(handle)
}

const KINDS = {
  agent: { name: 'Agente', tone: 'bg-agent-soft text-agent-foreground' },
  'external-agent': { name: 'Agente esterno', tone: 'bg-[#ece7fc] text-[#6640a5]' },
} as const

export function KindBadge({ kind, className }: { kind: AuthorKind; className?: string }) {
  if (kind === 'human') return null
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

function bot(handle: string, seed: number) {
  const eyes = seed % 3 === 0 ? 'M9 13h2m4 0h2' : 'M9.5 12v2m6-2v2'
  return (
    <svg viewBox="0 0 26 26" className="size-[83%]" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2" aria-hidden>
      <path d="M4.5 12a4 4 0 0 1 4-4h9a4 4 0 0 1 4 4v5a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3v-5ZM2 13v3m22-3v3" />
      <path d={handle === DEV_PROFILE ? 'M13 8V4m-1 0h2' : seed % 2 ? 'M8 8 6 4m12 4 2-4' : 'M13 8V4h4'} />
      <path d={eyes} strokeWidth="2.4" />
      <path d={seed % 2 ? 'M11 17h4' : 'M11 16.5q2 1.5 4 0'} strokeWidth="1.5" />
    </svg>
  )
}

export function AuthorAvatar({
  handle,
  kind,
  size = 'md',
  name,
  className,
}: {
  handle: string
  kind: AuthorKind
  size?: 'xs' | 'sm' | 'md'
  name?: string
  className?: string
}) {
  const actor = useActor(handle)
  const seed = Array.from(handle).reduce((s, char) => (Math.imul(s, 31) + char.charCodeAt(0)) >>> 0, 0)
  const [backgroundColor, color] = kind === 'agent' ? ['#ffdb8d', '#6d4800'] : swatches[seed % swatches.length]
  const words = (actor?.name ?? name ?? handle).trim().split(/\s+/)
  const initials = words.length > 1 ? words[0][0] + words.at(-1)![0] : words[0].slice(0, 2)
  return (
    <Avatar
      aria-hidden
      style={{ backgroundColor, color }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden font-semibold uppercase select-none',
        { xs: 'size-5 text-[9px]', sm: 'size-6 text-[10px]', md: 'size-[36px] text-[14px]' }[size],
        kind === 'human' ? 'rounded-full' : 'rounded-[28%]',
        className,
      )}
    >
      <AvatarFallback className="grid size-full place-items-center">
        {kind === 'human' ? <span data-initials={initials} className="before:content-[attr(data-initials)]" /> : bot(handle, seed)}
      </AvatarFallback>
    </Avatar>
  )
}
