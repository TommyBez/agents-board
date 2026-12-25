import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'

interface Face {
  icon?: LucideIcon
  label?: ReactNode
}

const faceClass = (icon?: LucideIcon, label?: ReactNode) => (label === undefined ? icon && 'icon-btn' : 'button')

const faceName = (icon?: LucideIcon, label?: ReactNode, title?: string) => (icon && label === undefined ? title : undefined)

export type ButtonProps = ComponentProps<'button'> & Face

export const Button = ({ icon: Icon, label, className, children, ...button }: ButtonProps) => (
  <button type="button" aria-label={faceName(Icon, label, button.title)} {...button} className={cn(faceClass(Icon, label), className)}>
    {Icon && <Icon />}
    {label}
    {children}
  </button>
)

export const ButtonLink = ({ icon: Icon, label, className, ...link }: ComponentProps<typeof Link> & Face) => (
  <Link aria-label={faceName(Icon, label, link.title)} {...link} className={cn(faceClass(Icon, label), className)}>
    {Icon && <Icon />}
    {label}
  </Link>
)
