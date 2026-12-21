import { createTwoFilesPatch } from 'diff'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { AccountMenu } from '@/components/account/account-menu'
import { ListSkeleton } from '@/components/account/skeletons'
import { Skeleton } from '@/components/skeleton'
import { db } from '@/lib/db'
import type { PublicationStatus } from '@/lib/db/schema'
import type { PublicationFile } from '@/lib/dev-agent/git-files'
import { getPublication, publicationFiles } from '@/lib/dev-agent/publications'
import { BASE_BRANCH, publicationBranch } from '@/lib/dev-agent/repository'
import { requireAdminUser } from '@/lib/session'
import { cn } from '@/lib/utils'

export const metadata: Metadata = { title: 'Pubblicazione di Dev — T-Board' }

const STATUS: Record<PublicationStatus, string> = {
  pending: 'In attesa di approvazione',
  publishing: 'Pubblicazione in corso',
  published: 'Pubblicata',
  invalidated: 'Decaduta',
}

const text = (bytes: Uint8Array | null): string | null => {
  if (!bytes) {
    return ''
  }
  if (bytes.includes(0)) {
    return null
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

const Diff = ({ file }: { file: PublicationFile }) => {
  const before = text(file.oldContent)
  const after = text(file.content)
  if (before === null || after === null) {
    return <p className="text-muted-foreground px-3 py-2 text-sm">File binario: {file.content?.byteLength ?? 0} byte dopo la modifica.</p>
  }
  const lines = createTwoFilesPatch(file.path, file.path, before, after).split('\n').slice(4)
  return (
    <pre className="overflow-x-auto text-xs leading-5">
      {lines.map((line, i) => (
        <span
          key={i}
          className={cn(
            'block px-3 whitespace-pre',
            line.startsWith('@@') && 'bg-muted text-muted-foreground',
            line.startsWith('+') && 'bg-emerald-500/10 text-emerald-900',
            line.startsWith('-') && 'bg-red-500/10 text-red-900'
          )}
        >
          {line}
        </span>
      ))}
    </pre>
  )
}

const Card = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
  <main className="bg-sidebar min-h-dvh px-4 py-8 md:py-12">
    <div className="bg-background mx-auto flex w-full max-w-5xl flex-col gap-8 rounded-lg p-6 shadow-sm md:p-8">
      <header className="flex flex-col gap-2">
        <p className="text-muted-foreground font-mono text-xs">T-Board · amministrazione · pubblicazione di Dev</p>
        <h1 className="text-2xl font-semibold tracking-tight break-words">{title}</h1>
        <AccountMenu isAdmin current="admin" />
      </header>
      {children}
    </div>
  </main>
)

interface PublicationProps {
  params: Promise<{ id: string }>
}

export default function PublicationPage({ params }: PublicationProps) {
  const id = requireAdminUser()
    .then(async () => await params)
    .then((route) => route.id)
  const publication = id.then(async (value) => (await getPublication(db, value)) ?? notFound())
  const files = id.then(async (value) => await publicationFiles(db, value))
  return (
    <Card title={<Suspense fallback={<Skeleton className="h-7 w-80 max-w-full" />}>{publication.then(({ title }) => title)}</Suspense>}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Stato</dt>
        <dd>
          <Suspense fallback={<Skeleton className="mt-0.5 w-48" />}>
            {publication.then(({ id: publicationId, status, pullUrl }) => (
              <>
                {STATUS[status]}
                {status === 'publishing' && (
                  <span className="text-muted-foreground block text-xs">
                    Se resta così, controlla su GitHub il branch{' '}
                    <span className="font-mono break-all">{publicationBranch(publicationId)}</span>
                  </span>
                )}
                {pullUrl !== null && (
                  <>
                    {' · '}
                    <a href={pullUrl} className="underline underline-offset-4" rel="noreferrer" target="_blank">
                      pull request
                    </a>
                  </>
                )}
              </>
            ))}
          </Suspense>
        </dd>
        <dt className="text-muted-foreground">Base ({BASE_BRANCH})</dt>
        <dd className="font-mono break-all">
          <Suspense fallback={<Skeleton className="mt-0.5 w-72 max-w-full" />}>{publication.then(({ base }) => base)}</Suspense>
        </dd>
        <dt className="text-muted-foreground">File</dt>
        <dd>
          <Suspense fallback={<Skeleton className="mt-0.5 w-8" />}>{files.then((list) => list.length)}</Suspense>
        </dd>
      </dl>

      <section aria-labelledby="body-title" className="flex flex-col gap-3">
        <h2 id="body-title" className="text-lg font-semibold">
          Corpo della pull request
        </h2>
        <Suspense fallback={<Skeleton className="h-24 rounded-md" />}>
          {publication.then(({ body }) => (
            <pre className="bg-muted/40 rounded-md border p-3 text-sm break-words whitespace-pre-wrap">{body || '(vuoto)'}</pre>
          ))}
        </Suspense>
      </section>

      <section aria-labelledby="diff-title" className="flex flex-col gap-4">
        <h2 id="diff-title" className="text-lg font-semibold">
          Diff
        </h2>
        <Suspense fallback={<ListSkeleton />}>
          {files.then((list) =>
            list.map((file) => (
              <article key={file.path} className="overflow-hidden rounded-md border">
                <p className="bg-muted/40 border-b px-3 py-2 font-mono text-sm break-all">
                  {file.status} {file.path}
                  {file.mode === '100755' ? ' (eseguibile)' : ''}
                </p>
                <Diff file={file} />
              </article>
            ))
          )}
        </Suspense>
      </section>
    </Card>
  )
}
