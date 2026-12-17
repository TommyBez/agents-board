import { CircleAlert } from 'lucide-react'

export function ErrorNote({ error, retry }: { error: string | null; retry?: () => void }) {
  return error ? (
    <div role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/5 px-3 py-2 text-[13px] text-destructive">
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 flex-1">{error}</span>
      {retry && (
        <button type="button" className="font-semibold underline" onClick={retry}>
          Riprova
        </button>
      )}
    </div>
  ) : null
}
