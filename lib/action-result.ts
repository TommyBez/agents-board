export type FormValues = Partial<Record<string, string>>

export type ActionResult =
  | { ok: true; id?: string; warning?: string; notice?: string; error?: never; values?: never }
  | { ok: false; error: string; values?: FormValues }

export const ACTION_FAILED = 'Operazione non riuscita, riprova.'

export const formValues = (form: FormData): FormValues =>
  Object.fromEntries([...form].filter((entry): entry is [string, string] => typeof entry[1] === 'string'))

export const keepValues = async (form: FormData, result: Promise<ActionResult>): Promise<ActionResult> => {
  const settled = await result
  return settled.ok ? settled : { ...settled, values: formValues(form) }
}
