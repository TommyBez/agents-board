export const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

export const localDate = (date = new Date()) => localInput(date).slice(0, 10)

export const tomorrow = () => new Date(new Date().setHours(24 + 9, 0, 0, 0))
