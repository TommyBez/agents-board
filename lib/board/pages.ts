interface Page<Item> {
  items: Item[]
  cursor: string | null | undefined
}

export const pages = async function* pages<Item>(load: (cursor: string | undefined) => Promise<Page<Item>>) {
  let cursor: string | undefined
  do {
    const page = await load(cursor)
    yield page
    cursor = page.cursor ?? undefined
  } while (cursor)
}

export const collectPages = async <Item>(
  load: (cursor: string | undefined, collected: number) => Promise<Page<Item>>,
  { maxItems = Infinity, maxPages = Infinity }: { maxItems?: number; maxPages?: number } = {}
): Promise<{ items: Item[]; next: string | null }> => {
  const items: Item[] = []
  let next: string | null = null
  let read = 0
  for await (const page of pages((cursor) => load(cursor, items.length))) {
    items.push(...page.items)
    next = page.cursor ?? null
    read += 1
    if (items.length >= maxItems || read >= maxPages) {
      break
    }
  }
  return { items, next }
}
