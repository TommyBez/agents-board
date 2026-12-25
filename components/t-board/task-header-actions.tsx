'use client'

import { Link2, MessageSquarePlus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { DialogButton } from '@/components/ui/dialog'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import type { Directory, WorkspaceActor } from '@/lib/types'

import { DirectMessageDialog } from './composer'
import { copyLink } from './ui'

export const CopyLinkButton = ({ href, label }: { href: string; label: string }) => (
  <Button
    icon={Link2}
    title={label}
    onClick={() => {
      void copyLink(href)
    }}
  />
)

interface WriteButtonProps {
  actor: WorkspaceActor
  directory: Promise<Directory>
  scheduledFiles: boolean
  base: string
}

export const WriteButton = ({ actor, ...writer }: WriteButtonProps) => (
  <DialogButton
    icon={MessageSquarePlus}
    label={<span className="hidden sm:inline">Scrivi</span>}
    className="max-sm:px-2.5"
    aria-label={`Scrivi a @${actor.handle}`}
    title="Scrivi"
    dialog={<DirectMessageDialog {...writer} actor={actor} channel={HOME_CHANNEL} />}
  />
)
