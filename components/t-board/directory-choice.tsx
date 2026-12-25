import { LockKeyhole, UserRound } from 'lucide-react'
import { Suspense } from 'react'

import { DEV_PROFILE } from '@/lib/agents'
import { actorLabel, peopleIn } from '@/lib/mentions'

import { actorItem, Choice } from './choice'
import type { ChoiceItem, ChoiceProps, Controlled } from './choice'
import { useDirectory } from './workspace-data'

interface DirectoryChoiceProps extends Omit<ChoiceProps, 'items'> {
  fixed: ChoiceItem[]
  pendingValue?: string
  children: (directory: ReturnType<typeof useDirectory>) => ChoiceItem[]
}

const LoadedChoice = ({ fixed, children, ...choice }: DirectoryChoiceProps) => (
  <Choice {...choice} items={[...fixed, ...children(useDirectory())]} />
)

export const DirectoryChoice = ({ pendingValue, ...props }: DirectoryChoiceProps) => (
  <Suspense fallback={<Choice {...props} value={pendingValue ?? props.value} items={props.fixed} disabled />}>
    <LoadedChoice {...props} />
  </Suspense>
)

export const ChannelSelect = ({ all, ...choice }: Omit<ChoiceProps, 'items'> & { all?: string }) => (
  <DirectoryChoice {...choice} fixed={all === undefined ? [] : [{ value: '', label: all }]}>
    {({ channels }) =>
      channels.map(({ path, isPrivate }) => ({
        value: path,
        label: `#${path}`,
        icon: isPrivate ? <LockKeyhole className="size-4 shrink-0" /> : undefined,
      }))
    }
  </DirectoryChoice>
)

interface AssigneeSelectProps extends Controlled<string | null> {
  channel: string
  allowDev?: boolean
}

export const AssigneeSelect = ({ channel, value, onChange, allowDev = true }: AssigneeSelectProps) => (
  <DirectoryChoice
    showLabel
    label="Assegna a"
    fixed={[{ value: '', label: 'Chiunque', icon: <UserRound size={15} className="text-muted-foreground shrink-0" /> }]}
    pendingValue=""
    value={value ?? ''}
    onChange={(next) => {
      onChange(next || null)
    }}
  >
    {(known) => {
      const { viewer } = known
      const { people, agents: all } = peopleIn(known, channel)
      const agents = all.filter((a) => a.canWrite !== false && (a.handle !== DEV_PROFILE || allowDev))
      const gone = value !== null && ![...people, ...agents].some((actor) => actor.handle === value)
      return [
        ...(gone ? [{ value, label: `@${value} · non disponibile`, disabled: true }] : []),
        ...people.filter(({ handle }) => handle === viewer).map((me) => actorItem(me, `Io (@${viewer})`)),
        ...agents.map((agent) => ({ ...actorItem(agent, actorLabel(agent)), group: 'Agenti' })),
        ...people.filter(({ handle }) => handle !== viewer).map((person) => ({ ...actorItem(person), group: 'Persone' })),
      ]
    }}
  </DirectoryChoice>
)
