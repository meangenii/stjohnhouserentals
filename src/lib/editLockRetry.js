// Retry only idempotent lock acquisition/renewal, never property saves or takeovers.
export async function retryEditLock(operation, {
  isCancelled = () => false,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (isCancelled()) return
    try {
      return await operation()
    } catch (error) {
      const transient = [408, 429, 500, 502, 503, 504].includes(error?.status) ||
        (error instanceof TypeError && !error.status)
      if (!transient || attempt === 3 || isCancelled()) throw error
      await wait(500 * (2 ** attempt))
    }
  }
}
