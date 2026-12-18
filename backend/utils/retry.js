const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// A missing status means the request never reached GitHub (network error).
export function isRetryableGitHubError(err) {
  if (!err?.status) return true
  if (err.status >= 500) return true
  if (err.status === 422 && /timed out|timeout/i.test(err.message || '')) return true
  if (err.status === 429) return true
  if (err.status === 403 && err.response?.headers?.['retry-after']) return true
  return false
}

// Git stderr is one big string, so match the transient failures we know about.
// Auth and permission errors are deliberately not retried.
export function isRetryableGitError(err) {
  return /could not resolve host|connection (reset|refused|timed out)|econnreset|etimedout|eai_again|operation timed out|timed out|rpc failed|early eof|unexpected disconnect|remote end hung up|index-pack failed|recv failure|send failure|http 5\d\d/i.test(
    err?.message || ''
  )
}

function retryDelay(err, attempt, baseDelayMs, maxDelayMs) {
  const retryAfter = Number(err?.response?.headers?.['retry-after'])
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(maxDelayMs, retryAfter * 1000)
  }
  const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1))
  const jitter = baseDelayMs ? Math.floor(Math.random() * Math.min(250, baseDelayMs)) : 0
  return backoff + jitter
}

export async function withRetry(
  fn,
  {
    attempts = 4,
    label = 'request',
    isRetryable = isRetryableGitHubError,
    baseDelayMs = 1000,
    maxDelayMs = 30000,
  } = {}
) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn()
    } catch (err) {
      if (attempt === attempts || !isRetryable(err)) throw err
      const wait = retryDelay(err, attempt, baseDelayMs, maxDelayMs)
      const reason = err.status
        ? `HTTP ${err.status}`
        : String(err.message || err).split('\n')[0].slice(0, 160)
      console.log(`  ${label} failed (${reason}), retrying in ${wait}ms (attempt ${attempt}/${attempts - 1})`)
      await sleep(wait)
    }
  }
}
