import type { Page } from '../types'

export const pages = async function* pages<Item>(
  load: (after: string | undefined) => Promise<Page<Item>>,
  after?: string
): AsyncGenerator<Page<Item>, void> {
  const page = await load(after)
  yield page
  if (typeof page.next === 'string') {
    yield* pages(load, page.next)
  }
}

export const collectPages = async <Item>(
  load: (after: string | undefined, collected: number) => Promise<Page<Item>>,
  { maxItems = Infinity, maxPages = Infinity }: { maxItems?: number; maxPages?: number } = {}
): Promise<Page<Item>> => {
  const items: Item[] = []
  let read = 0
  for await (const page of pages(async (after) => await load(after, items.length))) {
    items.push(...page.items)
    read += 1
    if (items.length >= maxItems || read >= maxPages) {
      return { items, next: page.next }
    }
  }
  return { items, next: null }
}
