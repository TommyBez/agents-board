import { CircleAlert } from 'lucide-react'

export const ErrorNote = ({ error, retry }: { error: string | null; retry?: () => void }) =>
  error !== null && (
    <div role="alert" className="bg-destructive/5 text-destructive flex items-start gap-2 rounded-lg px-3 py-2 text-[13px]">
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 flex-1">{error}</span>
      {retry && (
        <button type="button" className="font-semibold underline" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  )
