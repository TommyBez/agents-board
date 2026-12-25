import type { ComponentProps } from 'react'

export const TextArea = ({ label, hint, ...field }: { label: string; hint?: string } & ComponentProps<'textarea'>) => (
  <label className="label">
    {label}
    <textarea className="field" {...field} />
    {hint !== undefined && <span className="subtle">{hint}</span>}
  </label>
)
