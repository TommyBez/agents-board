import { use, useTransition } from 'react'
import type { ReactNode } from 'react'
import type { z } from 'zod/mini'

import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { ErrorNote } from '@/components/ui/error-note'
import type { Page } from '@/lib/types'

type Fetched<T> = { ok: true; page: T } | { ok: false; denied: boolean }

interface Loaded<T> {
  after?: string
  result: Promise<Fetched<T>>
}

export interface Paged<T> {
  url: (after?: string) => string
  schema: z.ZodMiniType<T>
  pages: Loaded<T>[]
}

const fetchPage = async <T,>(url: string, schema: z.ZodMiniType<T>): Promise<Fetched<T>> => {
  try {
    const response = await fetch(url, { cache: 'no-store' })
    if (response.ok) {
      return { ok: true, page: schema.parse(await response.json()) }
    }
    return { ok: false, denied: [401, 403, 404].includes(response.status) }
  } catch {
    return { ok: false, denied: false }
  }
}

const receivePage = async <T,>(page: T | Promise<T>): Promise<Fetched<T>> => {
  try {
    return { ok: true, page: await page }
  } catch {
    return { ok: false, denied: false }
  }
}

export const paged = <T,>(url: (after?: string) => string, schema: z.ZodMiniType<T>, first?: T | Promise<T>): Paged<T> => {
  const result = first === undefined ? fetchPage(url(), schema) : receivePage(first)
  return { url, schema, pages: [{ result }] }
}

const load = <T,>({ url, schema, pages }: Paged<T>, after: string | undefined, keep: number): Paged<T> => ({
  url,
  schema,
  pages: [...pages.slice(0, keep), { after, result: fetchPage(url(after), schema) }],
})

const usePages = <T,>({ pages }: Paged<T>): Fetched<T>[] => {
  const results: Fetched<T>[] = []
  for (const page of pages) {
    results.push(use(page.result))
  }
  return results
}

export const useItems = <T,>(list: Paged<Page<T>>): T[] => usePages(list).flatMap((result) => (result.ok ? result.page.items : []))

interface PagesProps<T> {
  list: Paged<T>
  onChange: (list: Paged<T>) => void
  label: string
  children: (pages: T[], denied: boolean) => ReactNode
}

export const Pages = <T extends Page<unknown>>({ list, onChange, label, children }: PagesProps<T>) => {
  const [loading, start] = useTransition()
  const results = usePages(list)
  const last = results.at(-1)
  const next = last?.ok === true ? last.page.next : null
  const change = (after: string | undefined, keep: number) => {
    start(() => {
      onChange(load(list, after, keep))
    })
  }
  const retry = () => {
    change(list.pages.at(-1)?.after, list.pages.length - 1)
  }
  return (
    <>
      {children(
        results.flatMap((result) => (result.ok ? [result.page] : [])),
        results.some((result) => !result.ok && result.denied)
      )}
      {last && !last.ok && !last.denied && <ErrorNote error="Aggiornamento non riuscito." retry={retry} />}
      {next !== null && (
        <>
          <button
            type="button"
            className="button small mx-auto my-2 flex"
            onClick={() => {
              change(next, list.pages.length)
            }}
            disabled={loading}
          >
            {label}
          </button>
          {loading && (
            <SkeletonStatus className="space-y-2.5 px-4 py-3">
              <Skeleton className="w-2/3" />
              <Skeleton className="w-1/2" />
            </SkeletonStatus>
          )}
        </>
      )}
    </>
  )
}
