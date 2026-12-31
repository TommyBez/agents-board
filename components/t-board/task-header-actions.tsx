'use client'

import { Link2, MessageSquarePlus } from 'lucide-react'

import { useDialog } from '@/components/ui/dialog'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import type { Directory, WorkspaceActor } from '@/lib/types'

import { DirectMessageDialog } from './composer'
import { copyLink } from './ui'

export const CopyLinkButton = ({ href, label }: { href: string; label: string }) => (
  <button
    type="button"
    className="icon-btn"
    aria-label={label}
    title={label}
    onClick={() => {
      void copyLink(href)
    }}
  >
    <Link2 />
  </button>
)

interface WriteButtonProps {
  actor: WorkspaceActor
  directory: Promise<Directory>
  scheduledFiles: boolean
  base: string
}

export const WriteButton = ({ actor, ...writer }: WriteButtonProps) => {
  const writing = useDialog()
  return (
    <>
      <button
        type="button"
        className="button max-sm:px-2.5"
        aria-label={`Message @${actor.handle} in the channel`}
        title="Message in channel"
        aria-haspopup="dialog"
        onClick={writing.handleShow}
      >
        <MessageSquarePlus />
        <span className="hidden sm:inline">Message in channel</span>
      </button>
      {writing.key > 0 && (
        <DirectMessageDialog
          {...writer}
          key={writing.key}
          open={writing.open}
          actor={actor}
          channel={HOME_CHANNEL}
          onClose={writing.handleClose}
        />
      )}
    </>
  )
}
