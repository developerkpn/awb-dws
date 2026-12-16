/** Runs tasks with the same key one after another, and tasks with other keys side by side. */
export function serialByKey() {
  const tails = new Map<string, Promise<unknown>>()

  return <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const next = (tails.get(key) ?? Promise.resolve()).then(run)

    const tail = next.then(
      () => undefined,
      () => undefined,
    )

    tails.set(key, tail)

    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key)
    })

    return next
  }
}
