export interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  shouldRetry?: (error: unknown, attempt: number) => boolean;
}

/**
 * Default classifier for transient errors: retries network timeouts, connection resets,
 * HTTP 408/425/429, and HTTP 5xx responses; fails fast on permanent 4xx errors.
 */
export function isTransientError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as {
    status?: number;
    statusCode?: number;
    code?: string | number;
    name?: string;
    message?: string;
    response?: { status?: number };
  };

  const status = err.status ?? err.statusCode ?? err.response?.status;
  if (typeof status === "number") {
    if (status === 408 || status === 425 || status === 429) return true;
    if (status >= 500 && status <= 599) return true;
    if (status >= 400 && status < 500) return false;
  }

  const code = String(err.code ?? "");
  if (
    /^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR_CONNECT_TIMEOUT|ABORT_ERR)$/i.test(
      code
    )
  ) {
    return true;
  }

  const message = String(err.message ?? "");
  if (/timeout|timed out|network|socket hang up|rate limit|temporarily unavailable|503|502|504/i.test(message)) {
    return true;
  }

  return false;
}

/**
 * Executes `operation` with bounded exponential backoff + jitter for transient failures.
 */
export async function withRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = Math.max(10, options.baseDelayMs ?? 200);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 2_000);
  const shouldRetry = options.shouldRetry ?? ((err) => isTransientError(err));

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !shouldRetry(error, attempt)) {
        throw error;
      }
      const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jitter = Math.floor(Math.random() * Math.max(10, Math.floor(expDelay * 0.2)));
      await new Promise((resolve) => setTimeout(resolve, expDelay + jitter));
    }
  }

  throw lastError;
}
