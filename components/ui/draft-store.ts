const MAX_DRAFTS = 24
const stores: Map<string, unknown>[] = []

export function draftStore<T>(isEmpty: (draft: T) => boolean) {
  const drafts = new Map<string, T>()
  stores.push(drafts)
  return {
    read: (key: string) => drafts.get(key),
    save(key: string, draft: T) {
      drafts.delete(key)
      if (!isEmpty(draft)) drafts.set(key, draft)
      if (drafts.size > MAX_DRAFTS) drafts.delete(drafts.keys().next().value!)
    },
    remove(key: string) {
      drafts.delete(key)
    },
  }
}

export function clearDrafts() {
  for (const drafts of stores) drafts.clear()
}
