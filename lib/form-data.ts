export const fields = (formData: FormData, key: string): string[] =>
  formData.getAll(key).map((value) => (typeof value === 'string' ? value.trim() : ''))

export const field = (formData: FormData, key: string): string => fields(formData, key).at(0) ?? ''
