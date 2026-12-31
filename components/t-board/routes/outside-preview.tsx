import 'server-only'
import type { ReactNode } from 'react'

import { previewing } from '@/app/spaces/[space]/workspace'

export const OutsidePreview = async ({ space, children }: { space: string; children: ReactNode }) =>
  await (!(await previewing(space)) && children)
