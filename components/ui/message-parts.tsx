import { formatFileSize } from '@ui-sdk/core/file-input'
import { Download, FileText } from 'lucide-react'
import { reactionDisplay } from '@/lib/messages/reactions'

function fileUrl(message: string, file: string, space?: string) {
  return `/api/files?${new URLSearchParams(space ? { message, file, space } : { message, file })}`
}

interface MessageAttachmentsProps {
  message: string
  files: { id: string; name: string; size: number }[]
  space?: string
}

export function MessageAttachments({ message, files, space }: MessageAttachmentsProps) {
  if (!files.length) return null
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((file) => (
        <a
          key={file.id}
          className="flex min-w-0 items-center gap-2.5 rounded-xl border bg-white p-2.5 text-sm hover:border-primary/40"
          href={fileUrl(message, file.id, space)}
          download={file.name}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-primary">
            <FileText size={17} />
          </span>
          <span className="min-w-0">
            <span className="block max-w-[190px] truncate font-medium">{file.name}</span>
            <span className="block text-xs text-muted-foreground">{formatFileSize(file.size, 'it')}</span>
          </span>
          <Download size={15} className="ml-auto shrink-0 text-muted-foreground" />
        </a>
      ))}
    </div>
  )
}

export function ReactionLabel({ emoji, count }: { emoji: string; count: number }) {
  return (
    <>
      {reactionDisplay(emoji).glyph}
      <span className="text-[12px] font-medium tabular-nums">{count}</span>
    </>
  )
}
