export const closeAll = async (closers) => {
  const close = closers.pop()
  if (!close) {
    return []
  }
  const failures = []
  try {
    await close()
  } catch (error) {
    failures.push(error)
  }
  return [...failures, ...(await closeAll(closers))]
}
