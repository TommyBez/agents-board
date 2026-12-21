import Image from 'next/image'

import { cn } from '@/lib/utils'

export const Brand = ({ className }: { className?: string }) => (
  <span className={cn('text-foreground inline-flex items-center gap-2.5 text-[22px] leading-none font-bold tracking-[-.055em]', className)}>
    <Image src="/icon.svg" width={34} height={34} alt="" loading="eager" unoptimized />
    T-Board
  </span>
)
