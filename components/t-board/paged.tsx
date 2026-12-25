import { use, useTransition } from 'react'
import type { ReactNode } from 'react'
import type { z } from 'zod/mini'

import { SkeletonStatus } from '@/components/skeleton'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import type { Page } from '@/lib/types'

interface Fetched<T> {
  page?: T
  denied?: boolean
}

export interface Paged<T> {
  load: (after?: string) => Promise<Fetched<T>>
  pages: { after?: string; result: Promise<Fetched<T>> }[]
}

export const paged = <T,>(url: (after?: string) => string, schema: z.ZodMiniType<T>, first?: T | Promise<T>): Paged<T> => {
  const load = async (after?: string, given?: T | Promise<T>): Promise<Fetched<T>> => {
    try {
      if (given !== undefined) {
        return { page: await given }
      }
      const response = await fetch(url(after), { cache: 'no-store' })
      return response.ok ? { page: schema.parse(await response.json()) } : { denied: [401, 403, 404].includes(response.status) }
    } catch {
      return { denied: false }
    }
  }
  return { load, pages: [{ result: load(undefined, first) }] }
}

interface PagesProps<T> {
  list: Paged<T>
  onChange: (list: Paged<T>) => void
  label: string
  children: (pages: T[], denied: boolean) => ReactNode
}

export const Pages = <T extends Page<unknown>>({ list, onChange, label, children }: PagesProps<T>) => {
  const [loading, start] = useTransition()
  const results: Fetched<T>[] = []
  for (const page of list.pages) {
    results.push(use(page.result))
  }
  const last = results.at(-1)
  const next = last?.page?.next ?? null
  const change = (after: string | undefined, keep: number) => {
    start(() => {
      onChange({ ...list, pages: [...list.pages.slice(0, keep), { after, result: list.load(after) }] })
    })
  }
  const retry = () => {
    change(list.pages.at(-1)?.after, list.pages.length - 1)
  }
  return (
    <>
      {children(
        results.flatMap((result) => result.page ?? []),
        results.some((result) => result.denied === true)
      )}
      {last?.denied === false && <ErrorNote error="Aggiornamento non riuscito." retry={retry} />}
      {next !== null && (
        <>
          <Button
            label={label}
            className="small mx-auto my-2 flex"
            onClick={() => {
              change(next, list.pages.length)
            }}
            disabled={loading}
          />
          {loading && <SkeletonStatus className="space-y-2.5 px-4 py-3" lines={['w-2/3', 'w-1/2']} />}
        </>
      )}
    </>
  )
}
