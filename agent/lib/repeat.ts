const timers = new Map<string, ReturnType<typeof setInterval>>()

export const stopRepeating = (id: string): void => {
  clearInterval(timers.get(id))
  timers.delete(id)
}

export const repeat = async <Args extends unknown[]>(
  id: string,
  every: number,
  run: (...args: Args) => Promise<void>,
  ...args: Args
): Promise<void> => {
  stopRepeating(id)
  timers.set(
    id,
    setInterval(() => {
      void run(...args)
    }, every)
  )
  await run(...args)
}
