export const mapInBatches = async <Item, Result>(
  items: readonly Item[],
  size: number,
  map: (item: Item) => Promise<Result>
): Promise<Result[]> => {
  const batches = Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size))
  const results = await Array.fromAsync(batches, async (batch) => await Promise.all(batch.map(map)))
  return results.flat()
}
