export const WECHAT_CLEANUP_TIMEOUT_MS = 30_000
export const WECHAT_CLEANUP_SETTLE_TIMEOUT_MS = WECHAT_CLEANUP_TIMEOUT_MS + 5_000

/** A bounded wait ended without proof that all owned resources were closed. */
export class IncompleteCleanupError extends Error {
  readonly code = "OWNED_RESOURCE_CLEANUP_INCOMPLETE"

  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = "IncompleteCleanupError"
  }
}

export function hasIncompleteCleanup(error: unknown): boolean {
  if (error instanceof IncompleteCleanupError) return true
  return error instanceof AggregateError && error.errors.some(hasIncompleteCleanup)
}
