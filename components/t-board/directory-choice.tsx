import { LockKeyhole, UserRound } from 'lucide-react'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { DEV_PROFILE } from '@/lib/agents'
import { actorLabel, peopleIn } from '@/lib/mentions'

import { actorItem, Choice } from './choice'
import type { ChoiceItem, ChoiceProps, Controlled } from './choice'
import { useDirectory } from './workspace-data'

type Directory = ReturnType<typeof useDirectory>

const WithDirectory = ({ children }: { children: (directory: Directory) => ReactNode }): ReactNode => children(useDirectory())

interface DirectoryChoiceProps extends Omit<ChoiceProps, 'items'> {
  fixed: ChoiceItem[]
  pendingValue?: string
  children: (directory: Directory) => ChoiceItem[]
}

export const DirectoryChoice = ({ fixed, pendingValue, children, ...choice }: DirectoryChoiceProps) => (
  <Suspense fallback={<Choice {...choice} value={pendingValue ?? choice.value} items={fixed} disabled />}>
    <WithDirectory>{(directory) => <Choice {...choice} items={[...fixed, ...children(directory)]} />}</WithDirectory>
  </Suspense>
)

interface ChannelSelectProps extends Omit<ChoiceProps, 'items'> {
  all?: string
}

export const ChannelSelect = ({ all, ...choice }: ChannelSelectProps) => (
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

const ANYONE: ChoiceItem = { value: '', label: 'Chiunque', icon: <UserRound size={15} className="text-muted-foreground shrink-0" /> }

interface AssigneeSelectProps extends Controlled<string | null> {
  channel: string
  allowDev?: boolean
}

export const AssigneeSelect = ({ channel, value, onChange, allowDev = true }: AssigneeSelectProps) => (
  <DirectoryChoice
    showLabel
    label="Assegna a"
    fixed={[ANYONE]}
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
