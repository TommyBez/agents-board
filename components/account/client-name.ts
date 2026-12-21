export const clientName = (name: string | null | undefined): string => {
  const given = name?.trim() ?? ''
  return given === '' ? 'Applicazione senza nome' : given
}
