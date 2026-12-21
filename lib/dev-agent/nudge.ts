import { z } from 'zod'

export const DISPATCH_PATH = '/eve/v1/t-board/dispatch'

export const nudgeSchema = z.object({ id: z.string() })
export type Nudge = z.infer<typeof nudgeSchema>
