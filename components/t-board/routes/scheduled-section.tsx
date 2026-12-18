import 'server-only'
import { schedules } from '@/app/(interno)/workspace'
import { Scheduled } from '../scheduled'

export async function ScheduledSection() {
  return <Scheduled schedules={await schedules()} />
}
