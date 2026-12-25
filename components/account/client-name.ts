export const clientName = (name: string | null | undefined): string => (name ?? '').trim() || 'Applicazione senza nome'
