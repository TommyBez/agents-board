import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createTwoFilesPatch } from 'diff'
import { pool } from '@/lib/db'
import { requireAdminUser } from '@/lib/session'
import { getPublication, publicationFiles, type PublicationFile, type PublicationStatus } from '@/lib/dev-agent/publications'
import { AccountMenu } from '@/components/onboarding/account-menu'
import { cn } from '@/lib/utils'

export const metadata: Metadata = { title: 'Pubblicazione di Dev — Bacheca' }

const STATUS: Record<PublicationStatus, string> = { pending: 'In attesa di approvazione', published: 'Pubblicata', invalidated: 'Decaduta' }

/** Text when it decodes as UTF-8 and has no NUL byte; null for binary content. */
function text(bytes: Uint8Array | null): string | null {
  if (!bytes) return ''
  if (bytes.includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

function Diff({ file }: { file: PublicationFile }) {
  const before = text(file.oldContent)
  const after = text(file.content)
  if (before === null || after === null) {
    return <p className="px-3 py-2 text-sm text-muted-foreground">File binario: {file.content?.byteLength ?? 0} byte dopo la modifica.</p>
  }
  // Without the two header lines: the article header names the file.
  const lines = createTwoFilesPatch(file.path, file.path, before, after).split('\n').slice(4)
  return (
    <pre className="overflow-x-auto text-xs leading-5">
      {lines.map((line, i) => (
        <span
          key={i}
          className={cn(
            'block whitespace-pre px-3',
            line.startsWith('@@') && 'bg-muted text-muted-foreground',
            line.startsWith('+') && 'bg-emerald-500/10 text-emerald-900 dark:text-emerald-200',
            line.startsWith('-') && 'bg-red-500/10 text-red-900 dark:text-red-200',
          )}
        >
          {line}
        </span>
      ))}
    </pre>
  )
}

// What Dev asks the administrator to publish, exactly as stored: the approval in the thread links here.
export default async function PublicationPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminUser()
  const { id } = await params
  const publication = await getPublication(pool, id)
  if (!publication) notFound()
  const files = await publicationFiles(pool, publication.id)

  return (
    <main className="min-h-dvh bg-sidebar px-4 py-8 md:py-12">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 rounded-lg bg-background p-6 shadow-sm md:p-8">
        <header className="flex flex-col gap-2">
          <p className="font-mono text-xs text-muted-foreground">Bacheca · amministrazione · pubblicazione di Dev</p>
          <h1 className="text-2xl font-semibold tracking-tight break-words">{publication.title}</h1>
          <AccountMenu isAdmin current="admin" />
        </header>

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Stato</dt>
          <dd>
            {STATUS[publication.status]}
            {publication.pullUrl ? (
              <>
                {' · '}
                <a href={publication.pullUrl} className="underline underline-offset-4" rel="noreferrer" target="_blank">
                  pull request
                </a>
              </>
            ) : null}
          </dd>
          <dt className="text-muted-foreground">Base (main)</dt>
          <dd className="font-mono break-all">{publication.base}</dd>
          <dt className="text-muted-foreground">File</dt>
          <dd>{files.length}</dd>
        </dl>

        <section aria-labelledby="body-title" className="flex flex-col gap-3">
          <h2 id="body-title" className="text-lg font-semibold">
            Corpo della pull request
          </h2>
          {/* Shown as written, not rendered: what GitHub will receive. */}
          <pre className="whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3 text-sm">{publication.body || '(vuoto)'}</pre>
        </section>

        <section aria-labelledby="diff-title" className="flex flex-col gap-4">
          <h2 id="diff-title" className="text-lg font-semibold">
            Diff
          </h2>
          {files.map((file) => (
            <article key={file.path} className="overflow-hidden rounded-md border">
              <p className="border-b bg-muted/40 px-3 py-2 font-mono text-sm break-all">
                {file.status} {file.path}
                {file.mode === '100755' ? ' (eseguibile)' : ''}
              </p>
              <Diff file={file} />
            </article>
          ))}
        </section>
      </div>
    </main>
  )
}
