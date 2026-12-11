export async function fetchJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url, { cache: 'no-store' })
  // SWR keeps the last payload on errors and uses the server fallback for undefined.
  // A denial must replace both, even if the next refresh fails.
  if (response.status === 401 || response.status === 403 || response.status === 404) return null
  if (!response.ok) throw new Error(`Richiesta fallita (${response.status})`)
  return response.json() as Promise<T>
}
