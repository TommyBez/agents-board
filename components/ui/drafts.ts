const MAX_DRAFTS = 24

export const draftsFor = <T>(isEmpty: (draft: T) => boolean) => {
  const kept = new Map<string, T>()
  return {
    read: (key: string) => kept.get(key),
    save(key: string, draft: T) {
      kept.delete(key)
      if (!isEmpty(draft)) {
        kept.set(key, draft)
      }
      if (kept.size > MAX_DRAFTS) {
        const [oldest] = kept.keys()
        kept.delete(oldest)
      }
    },
    remove(key: string) {
      kept.delete(key)
    },
  }
}
