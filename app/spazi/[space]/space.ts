import 'server-only'
import { cache } from 'react'
import { pool } from '@/lib/db'
import { membership } from '@/lib/spaces/access'

export const spaceOf = cache((userId: string, path: string) => membership(pool, userId, path))
