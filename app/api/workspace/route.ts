import { memberRoute } from '@/lib/api-route'
import { workspaceData } from '@/lib/channels/directory'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'

export const GET = memberRoute(async ({ member }) => workspaceData(member, await channelAccess(pool, member.userId)))
