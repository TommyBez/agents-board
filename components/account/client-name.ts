export function clientName(name: string | null | undefined): string {
  return name?.trim() || 'Applicazione senza nome'
}
