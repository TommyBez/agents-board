import type { Key } from './workspace'

export async function fetchJson<T>(url: Key<T>, { signal }: { signal?: AbortSignal } = {}): Promise<T | null> {
  const response = await fetch(url, { cache: 'no-store', signal })
  if (response.status === 401 || response.status === 403 || response.status === 404) return null
  if (!response.ok) throw new Error(`Richiesta fallita (${response.status})`)
  return response.json() as Promise<T>
}
