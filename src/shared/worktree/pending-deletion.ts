/** Marked-after-merge workspaces: rendered last with a strikethrough, auto-removed after a week. */
export const PENDING_DELETION_GRACE_MS = 7 * 24 * 60 * 60 * 1000

/** True once the marker's grace period has elapsed; a future marker is a clock error and stays pending. */
export function isPendingDeletionExpired(
  pendingDeletionAt: number | undefined,
  now: number
): boolean {
  return pendingDeletionAt !== undefined && pendingDeletionAt + PENDING_DELETION_GRACE_MS <= now
}
