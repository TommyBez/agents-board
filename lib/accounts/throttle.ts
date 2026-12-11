import 'server-only'
import { headers } from 'next/headers'

const TEN_MINUTES = 10 * 60 * 1000

// Per-instance limits. The database enforces the shared administrator cooldown and request budget.
const recent = new Map<string, number[]>()

export function throttled(key: string, limit: number): boolean {
  const now = Date.now()
  const hits = (recent.get(key) ?? []).filter((at) => now - at < TEN_MINUTES)
  if (recent.size > 10_000) recent.clear()
  const blocked = hits.length >= limit
  // Only the most recent limit hits affect a future decision, including rejected attempts.
  if (blocked) hits.shift()
  hits.push(now)
  recent.set(key, hits)
  return blocked
}

export async function clientIp(): Promise<string> {
  const h = await headers()
  return h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
}
