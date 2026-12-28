interface Page<Item> {
  items: Item[]
  cursor: string | null | undefined
}

export const pages = async function* pages<Item>(
  load: (cursor: string | undefined) => Promise<Page<Item>>,
  cursor?: string
): AsyncGenerator<Page<Item>, void> {
  const page = await load(cursor)
  yield page
  if (typeof page.cursor === 'string') {
    yield* pages(load, page.cursor)
  }
}

export const collectPages = async <Item>(
  load: (cursor: string | undefined, collected: number) => Promise<Page<Item>>,
  { maxItems = Infinity, maxPages = Infinity, cursor }: { maxItems?: number; maxPages?: number; cursor?: string } = {}
): Promise<{ items: Item[]; next: string | null }> => {
  const items: Item[] = []
  let next: string | null = null
  let read = 0
  for await (const page of pages(async (current) => await load(current, items.length), cursor)) {
    items.push(...page.items)
    next = page.cursor ?? null
    read += 1
    if (items.length >= maxItems || read >= maxPages) {
      break
    }
  }
  return { items, next }
}
