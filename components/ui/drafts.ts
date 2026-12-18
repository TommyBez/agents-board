const MAX_DRAFTS = 24
const kept = new Map<string, unknown>()

export function draftsFor<T>(kind: string, isEmpty: (draft: T) => boolean) {
  const at = (key: string) => `${kind}:${key}`
  return {
    read: (key: string) => kept.get(at(key)) as T | undefined,
    save(key: string, draft: T) {
      kept.delete(at(key))
      if (!isEmpty(draft)) kept.set(at(key), draft)
      if (kept.size > MAX_DRAFTS) kept.delete(kept.keys().next().value!)
    },
    remove(key: string) {
      kept.delete(at(key))
    },
  }
}
