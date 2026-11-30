import { getRepoExecutionHostId, type ExecutionHostId } from '../shared/execution-host'
import { isPendingDeletionExpired } from '../shared/worktree/pending-deletion'
import type { WorktreeMeta } from '../shared/worktree/meta-types'
import type { Store } from './persistence'

export const PENDING_DELETION_SWEEP_INTERVAL_MS = 60 * 60 * 1000

export type PendingDeletionRemovalTarget = {
  id: string
  hostId: ExecutionHostId
}

/** Expired pending-deletion worktrees, deduped so the sweeper never asks a host to delete another host's row. */
export function collectExpiredPendingDeletions(
  store: Store,
  now: number
): PendingDeletionRemovalTarget[] {
  const byHost = new Map<string, PendingDeletionRemovalTarget>()

  const consider = (worktreeId: string, meta: WorktreeMeta): void => {
    if (!isPendingDeletionExpired(meta.pendingDeletionAt, now)) {
      return
    }
    const hostId = meta.hostId ?? ('local' as ExecutionHostId)
    const key = `${hostId}\0${worktreeId}`
    if (!byHost.has(key)) {
      byHost.set(key, { id: worktreeId, hostId })
    }
  }

  for (const [worktreeId, meta] of Object.entries(store.getAllWorktreeMeta())) {
    consider(worktreeId, meta)
  }
  // Same-id rows on several hosts keep one meta each; enumerate each host a repo declares.
  const hostIds = new Set<ExecutionHostId>()
  for (const repo of store.getRepos()) {
    hostIds.add(getRepoExecutionHostId(repo))
  }
  for (const hostId of hostIds) {
    const perHost = store.getAllWorktreeMetaForHost?.(hostId) ?? {}
    for (const [worktreeId, meta] of Object.entries(perHost)) {
      consider(worktreeId, meta)
    }
  }

  const targets = [...byHost.values()]
  targets.sort((a, b) => a.hostId.localeCompare(b.hostId) || a.id.localeCompare(b.id))
  return targets
}

export function schedulePendingDeletionSweep(args: {
  store: Store
  removeWorktree: (worktreeId: string, hostId?: ExecutionHostId) => Promise<unknown>
  isQuitting?: () => boolean
  intervalMs?: number
}): () => void {
  const { store, removeWorktree, isQuitting } = args
  const intervalMs = args.intervalMs ?? PENDING_DELETION_SWEEP_INTERVAL_MS
  const sweep = async (): Promise<void> => {
    if (isQuitting?.()) {
      return
    }
    const targets = collectExpiredPendingDeletions(store, Date.now())
    // One stuck workspace must not skip the rest: remove each independently so
    // a single refusal (dirty tree, live PTY) never strands later rows.
    for (const target of targets) {
      try {
        await removeWorktree(target.id, target.hostId)
      } catch (error) {
        console.warn(
          `[worktrees] Failed to sweep pending-deletion workspace ${target.id}:`,
          error
        )
      }
    }
  }
  // Expired rows must clear on startup instead of waiting a fresh hour-long
  // tick; a restart would otherwise reset the timer and strand them indefinitely.
  void sweep()
  const timer = setInterval(() => void sweep(), intervalMs)
  timer.unref?.()
  return () => clearInterval(timer)
}
