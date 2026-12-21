import 'server-only'
import { schedules } from '@/app/(interno)/workspace'

import { Scheduled } from '../scheduled'

export const ScheduledSection = async () => <Scheduled schedules={await schedules()} />
