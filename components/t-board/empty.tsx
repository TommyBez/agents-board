import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export function Empty({
  icon: Icon,
  title,
  action,
}: {
  icon: LucideIcon
  title: string
  action?: ReactNode
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 p-6 text-center">
      <div className="mb-2 grid size-12 place-items-center rounded-2xl bg-accent text-primary">
        <Icon size={23} strokeWidth={1.7} />
      </div>
      <h2 className="text-lg font-semibold tracking-tight text-balance">{title}</h2>
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}
