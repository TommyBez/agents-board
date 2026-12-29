import { spaceTitle } from '@/lib/spaces/model'
import type { SpaceOption } from '@/lib/spaces/model'
import { cn } from '@/lib/utils'

const SWATCHES = [
  ['#e4eaff', '#2b47c2'],
  ['#dcf3e9', '#116b48'],
  ['#efe8ff', '#5b32b8'],
  ['#fef0d2', '#935804'],
  ['#d8eeff', '#165a8a'],
  ['#fce0ea', '#9c3657'],
  ['#ecf1c4', '#556112'],
] as const

const SIZES = {
  xs: 'size-[18px] rounded-[5px] text-[9px]',
  sm: 'size-6 rounded-lg text-[10px]',
  md: 'size-8 rounded-xl text-xs',
} as const

const seedOf = (value: string) => {
  let seed = 0
  for (const character of value) {
    seed = (seed * 31 + (character.codePointAt(0) ?? 0)) % 2 ** 32
  }
  return seed
}

interface SpaceAvatarProps {
  space: Pick<SpaceOption, 'id' | 'name'>
  size?: keyof typeof SIZES
  className?: string
}

export const SpaceAvatar = ({ space, size = 'sm', className }: SpaceAvatarProps) => {
  const title = spaceTitle(space)
  const [backgroundColor, color] = SWATCHES[seedOf(space.id) % SWATCHES.length]
  return (
    <span
      aria-hidden
      style={{ backgroundColor, color }}
      className={cn('inline-grid shrink-0 place-items-center font-semibold tracking-[.02em] uppercase select-none', SIZES[size], className)}
    >
      {title.slice(0, 2)}
    </span>
  )
}
