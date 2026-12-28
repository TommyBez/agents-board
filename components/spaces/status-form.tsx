'use client'

import { toast } from '@ui-sdk/react/toast'
import type { ReactNode } from 'react'

import { ActionForm } from '@/components/ui/action-form'
import { setSpaceStatus } from '@/lib/spaces/actions'

interface StatusFormProps {
  space: string
  status: 'active' | 'paused' | 'archived'
  confirm?: string
  acknowledge?: boolean
  className: string
  children: ReactNode
}

export const StatusForm = ({ space, status, ...form }: StatusFormProps) => (
  <ActionForm
    {...form}
    action={setSpaceStatus.bind(null, { space, status })}
    onSuccess={({ notice, warning }) => {
      if (notice !== undefined && warning === undefined) {
        toast(notice)
      }
    }}
  />
)
