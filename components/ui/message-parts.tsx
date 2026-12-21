import { formatFileSize } from '@ui-sdk/core/file-input'
import { Download, FileText } from 'lucide-react'

import { reactionDisplay } from '@/lib/messages/reactions'

const fileUrl = (message: string, file: string, space?: string) =>
  `/api/files?${new URLSearchParams(space === undefined ? { message, file } : { message, file, space })}`

interface MessageAttachmentsProps {
  message: string
  files: { id: string; name: string; size: number }[]
  space?: string
}

export const MessageAttachments = ({ message, files, space }: MessageAttachmentsProps) => {
  if (!files.length) {
    return null
  }
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((file) => (
        <a
          key={file.id}
          className="hover:border-primary/40 flex min-w-0 items-center gap-2.5 rounded-xl border bg-white p-2.5 text-sm"
          href={fileUrl(message, file.id, space)}
          download={file.name}
        >
          <span className="bg-accent text-primary grid size-8 shrink-0 place-items-center rounded-lg">
            <FileText size={17} />
          </span>
          <span className="min-w-0">
            <span className="block max-w-[190px] truncate font-medium">{file.name}</span>
            <span className="text-muted-foreground block text-xs">{formatFileSize(file.size, 'it')}</span>
          </span>
          <Download size={15} className="text-muted-foreground ml-auto shrink-0" />
        </a>
      ))}
    </div>
  )
}

export const ReactionLabel = ({ emoji, count }: { emoji: string; count: number }) => (
  <>
    {reactionDisplay(emoji).glyph}
    <span className="text-[12px] font-medium tabular-nums">{count}</span>
  </>
)
