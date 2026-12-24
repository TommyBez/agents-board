import { memberAccessOptions } from '@/lib/accounts/member-access'
import type { MemberAction } from '@/lib/accounts/member-access'
import type { ActionResult } from '@/lib/action-result'
import type { ArchivedChannelRow, MemberRow } from '@/lib/admin'
import { formatDate } from '@/lib/dates'

import { ActionButtons } from './action-buttons'
import type { AdminAction } from './action-buttons'
import { Empty } from './empty'
import { MEMBER_ACTION_BUTTONS } from './member-actions'

type ChangeAccess = (userId: string, action: MemberAction) => Promise<ActionResult>

const memberActions = ({ id, suspended }: MemberRow, changeAccess: ChangeAccess): AdminAction[] =>
  memberAccessOptions(suspended).map((action) => ({ ...MEMBER_ACTION_BUTTONS[action], action: changeAccess.bind(null, id, action) }))

export const MemberList = ({ members, viewerId, changeAccess }: { members: MemberRow[]; viewerId: string; changeAccess: ChangeAccess }) => (
  <ul className="divide-border border-border flex flex-col divide-y rounded-md border">
    {members.map((member) => (
      <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            {member.name === '' ? 'Profilo da completare' : member.name}
            {member.handle !== null && <span className="text-muted-foreground font-mono text-xs">@{member.handle}</span>}
            {member.isAdmin && <span className="bg-secondary rounded-sm px-1.5 py-0.5 text-xs font-medium">Amministratore</span>}
            {member.suspended && (
              <span className="bg-destructive/10 text-destructive rounded-sm px-1.5 py-0.5 text-xs font-medium">Sospeso</span>
            )}
          </p>
          <p className="text-muted-foreground text-xs wrap-anywhere">
            {member.email} · creato il {formatDate(member.createdAt)}
          </p>
        </div>
        {!member.isAdmin && member.id !== viewerId && <ActionButtons actions={memberActions(member, changeAccess)} />}
      </li>
    ))}
  </ul>
)

export const ArchivedChannelList = ({
  channels,
  restore,
}: {
  channels: ArchivedChannelRow[]
  restore: (input: { channel: string }) => Promise<ActionResult>
}) => {
  if (channels.length === 0) {
    return <Empty>Nessun canale archiviato.</Empty>
  }
  return (
    <ul className="divide-border border-border flex flex-col divide-y rounded-md border">
      {channels.map((channel) => (
        <li key={channel.path} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="font-mono text-sm font-medium">#{channel.path}</p>
            <p className="text-muted-foreground text-xs">
              Archiviato il {formatDate(channel.archivedAt)}
              {channel.archivedBy !== null && <> da @{channel.archivedBy}</>}
            </p>
          </div>
          <ActionButtons actions={[{ label: 'Ripristina', action: restore.bind(null, { channel: channel.path }) }]} />
        </li>
      ))}
    </ul>
  )
}
