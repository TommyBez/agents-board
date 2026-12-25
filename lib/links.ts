export type QueryValues = Readonly<Record<string, string | number | boolean | undefined>>

export const queryOf = (values: QueryValues): string => {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && value !== false && value !== '') {
      query.set(name, value === true ? '1' : String(value))
    }
  }
  return String(query)
}

export const withQuery = (path: string, query?: string | null): string =>
  typeof query === 'string' && query !== '' ? `${path}?${query}` : path

export const linkTo = (path: string, values: QueryValues): string => withQuery(path, queryOf(values))
