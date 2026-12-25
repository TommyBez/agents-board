'use client'

import { Link2, MessageSquarePlus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { DialogButton } from '@/components/ui/dialog'
import type { WorkspaceActor } from '@/lib/types'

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

export const WriteButton = ({ actor }: { actor: WorkspaceActor }) => (
  <DialogButton
    icon={MessageSquarePlus}
    label={<span className="hidden sm:inline">Scrivi</span>}
    className="max-sm:px-2.5"
    aria-label={`Scrivi a @${actor.handle}`}
    title="Scrivi"
    dialog={<DirectMessageDialog actor={actor} here />}
  />
)
