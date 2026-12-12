/** Board pages in order until `load` returns no cursor. Stop iterating to stop loading. */
export async function* pages<T>(load: (cursor: string | undefined) => Promise<{ items: T[]; cursor: string | null | undefined }>) {
  let cursor: string | undefined
  do {
    const page = await load(cursor)
    yield page.items
    cursor = page.cursor ?? undefined
  } while (cursor)
}
