import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'

interface Face {
  icon?: LucideIcon
  label: ReactNode
}

type Labelled<Tag extends 'button' | typeof Link> = Omit<ComponentProps<Tag>, 'children'> & Face
type Iconic<Tag extends 'button' | typeof Link> = Omit<ComponentProps<Tag>, 'children'> & { icon: LucideIcon }

const Content = ({ icon: Icon, label }: Face) => (
  <>
    {Icon && <Icon />}
    {label}
  </>
)

export const Button = ({ icon, label, className, ...button }: Labelled<'button'>) => (
  <button type="button" {...button} className={cn('button', className)}>
    <Content icon={icon} label={label} />
  </button>
)

export const IconButton = ({ icon: Icon, className, ...button }: Iconic<'button'>) => (
  <button type="button" aria-label={button.title} {...button} className={cn('icon-btn', className)}>
    <Icon />
  </button>
)

export const ButtonLink = ({ icon, label, className, ...link }: Labelled<typeof Link>) => (
  <Link {...link} className={cn('button', className)}>
    <Content icon={icon} label={label} />
  </Link>
)

export const IconLink = ({ icon: Icon, className, ...link }: Iconic<typeof Link>) => (
  <Link aria-label={link.title} {...link} className={cn('icon-btn', className)}>
    <Icon />
  </Link>
)
