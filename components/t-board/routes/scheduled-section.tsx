import 'server-only'
import { schedules } from '@/app/spaces/[space]/workspace'

import { Scheduled } from '../scheduled'

export const ScheduledSection = async ({ space }: { space: string }) => <Scheduled space={space} schedules={await schedules(space)} />
