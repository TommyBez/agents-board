// Eve imports this module by relative path: no 'server-only', no '@/' alias.
// The Next app and Eve each own their PostgreSQL pool.
export interface Queryable {
  query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount?: number | null }>
}
