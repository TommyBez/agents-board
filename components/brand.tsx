import Image from 'next/image'
import { cn } from '@/lib/utils'

export function Brand({ className }: { className?: string }) {
  return (
    <span
      className={cn('inline-flex items-center gap-2.5 text-[22px] leading-none font-bold tracking-[-.055em] text-foreground', className)}
    >
      <Image src="/icon.svg" width={34} height={34} alt="" loading="eager" unoptimized />
      T-Board
    </span>
  )
}
