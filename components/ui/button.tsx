import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'

interface Face {
  icon?: LucideIcon
  label?: ReactNode
}

const faceClass = ({ icon, label }: Face) => (label === undefined ? icon && 'icon-btn' : 'button')

const faceName = ({ icon, label }: Face, title?: string) => (icon && label === undefined ? title : undefined)

export type ButtonProps = ComponentProps<'button'> & Face

export const Button = ({ icon: Icon, label, className, children, ...button }: ButtonProps) => (
  <button
    type="button"
    aria-label={faceName({ icon: Icon, label }, button.title)}
    {...button}
    className={cn(faceClass({ icon: Icon, label }), className)}
  >
    {Icon && <Icon />}
    {label}
    {children}
  </button>
)

export const ButtonLink = ({ icon: Icon, label, className, ...link }: ComponentProps<typeof Link> & Face) => (
  <Link aria-label={faceName({ icon: Icon, label }, link.title)} {...link} className={cn(faceClass({ icon: Icon, label }), className)}>
    {Icon && <Icon />}
    {label}
  </Link>
)
