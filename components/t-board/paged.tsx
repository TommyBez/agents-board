import { use, useEffect, useEffectEvent, useTransition } from 'react'
import type { ReactNode } from 'react'
import type { z } from 'zod/mini'

import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { ErrorNote } from '@/components/ui/error-note'
import type { Page } from '@/lib/types'

type Fetched<T> = { ok: true; page: T } | { ok: false; denied: boolean }

interface Loaded<T> {
  after?: string
  auto: number
  result: Promise<Fetched<T>>
}

export interface Paged<T> {
  url: (after?: string) => string
  schema: z.ZodMiniType<T>
  pages: Loaded<T>[]
}

export interface PagesState {
  retry: () => void
  loading: boolean
  autoAdvancing: boolean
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
  return { url, schema, pages: [{ auto: 0, result }] }
}

const load = <T,>({ url, schema, pages }: Paged<T>, after: string | undefined, keep: number, auto = 0): Paged<T> => ({
  url,
  schema,
  pages: [...pages.slice(0, keep), { after, auto, result: fetchPage(url(after), schema) }],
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
  autoAdvanceEmpty?: number
  children: (pages: T[], denied: boolean, state: PagesState) => ReactNode
}

const canAutoAdvance = <T extends Page<unknown>>(
  last: Fetched<T> | undefined,
  lastLoaded: Loaded<T> | undefined,
  loading: boolean,
  autoAdvanceEmpty: number
): string | null => {
  if (autoAdvanceEmpty <= 0 || loading || last?.ok !== true || last.page.items.length > 0) {
    return null
  }
  const { next } = last.page
  if (next === null || next === lastLoaded?.after || (lastLoaded?.auto ?? 0) >= autoAdvanceEmpty) {
    return null
  }
  return next
}

export const Pages = <T extends Page<unknown>>({ list, onChange, label, autoAdvanceEmpty = 0, children }: PagesProps<T>) => {
  const [loading, start] = useTransition()
  const results = usePages(list)
  const last = results.at(-1)
  const lastLoaded = list.pages.at(-1)
  const next = last?.ok === true ? last.page.next : null
  const change = (after: string | undefined, keep: number, auto = 0) => {
    start(() => {
      onChange(load(list, after, keep, auto))
    })
  }
  const retry = () => {
    change(lastLoaded?.after, list.pages.length - 1, 0)
  }
  const nextAuto = canAutoAdvance(last, lastLoaded, loading, autoAdvanceEmpty)
  const advance = useEffectEvent((cursor: string, count: number, auto: number) => {
    change(cursor, count, auto)
  })
  useEffect(() => {
    if (nextAuto !== null) {
      advance(nextAuto, list.pages.length, (lastLoaded?.auto ?? 0) + 1)
    }
  }, [nextAuto, list.pages.length, lastLoaded?.auto])
  const autoAdvancing = nextAuto !== null || (loading && (lastLoaded?.auto ?? 0) > 0)
  return (
    <>
      {children(
        results.flatMap((result) => (result.ok ? [result.page] : [])),
        results.some((result) => !result.ok && result.denied),
        { retry, loading, autoAdvancing }
      )}
      {last && !last.ok && !last.denied && <ErrorNote error="Aggiornamento non riuscito." retry={retry} />}
      {next !== null && !autoAdvancing && (
        <>
          <button
            type="button"
            className="button small mx-auto my-2 flex"
            onClick={() => {
              change(next, list.pages.length, 0)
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
