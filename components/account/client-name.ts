/** An OAuth client's self-declared name, as consent and settings show it. */
export function clientName(name: string | null | undefined): string {
  return name?.trim() || 'Applicazione senza nome'
}
