import type { ComponentProps } from 'react'

export const TextArea = ({ label, ...field }: { label: string } & ComponentProps<'textarea'>) => (
  <label className="label">
    {label}
    <textarea className="field" {...field} />
  </label>
)
