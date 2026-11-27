import type { PersistedUIState } from '../persisted-ui-state-types'
import { compareCodePoints, createSidebarTextComparator } from '../sidebar-list/text-order'

export type WorkspaceSortBy = PersistedUIState['sortBy']

/** New workspaces get a createdAt + CREATE_GRACE_MS floor so ambient terminal activity cannot immediately bury them in Recent. */
export const CREATE_GRACE_MS = 5 * 60 * 1000

/** Apply the grace floor during its time window; non-finite timestamps receive none. */
export function recentActivityWithCreateGrace(
  lastActivityAt: number,
  createdAt: number | undefined,
  now: number
): number {
  if (
    createdAt === undefined ||
    !Number.isFinite(createdAt) ||
    now >= createdAt + CREATE_GRACE_MS
  ) {
    return lastActivityAt
  }
  return Math.max(lastActivityAt, createdAt + CREATE_GRACE_MS)
}

/** How one surface reads the sort keys from its own rows. */
export type WorkspaceRowSortReader<Row> = {
  label: (row: Row) => string
  /** Host-qualified id; breaks ties between rows whose labels are equal. */
  identity: (row: Row) => string
  repoLabel: (row: Row) => string
  /** Already floored by recentActivityWithCreateGrace. */
  recentActivity: (row: Row) => number
  /** Higher ranks sort first; null sorts after every ranked row. */
  manualRank: (row: Row) => number | null
  /** Agent activity: the desktop ranks live agent attention, the phone the desktop's saved order. Ties fall to the label. */
  compareSmart: (a: Row, b: Row) => number
  /** Marked-for-deletion rows sink below every other row; older markers sink within the pending set. */
  pendingDeletionRank?: (row: Row) => number | null
}

function compareManualRank(a: number | null, b: number | null): number {
  if (a !== null && b !== null) {
    return b - a
  }
  if (a !== null) {
    return -1
  }
  return b !== null ? 1 : 0
}

function comparePendingDeletion(a: number | null, b: number | null): number {
  if (a === null && b === null) {
    return 0
  }
  if (a === null) {
    return -1
  }
  if (b === null) {
    return 1
  }
  // Newer markers sink less far than older ones.
  return b - a
}

export function buildWorkspaceRowComparator<Row>(
  sortBy: WorkspaceSortBy,
  read: WorkspaceRowSortReader<Row>
): (a: Row, b: Row) => number {
  const compareText = createSidebarTextComparator()
  const byLabel = (a: Row, b: Row): number =>
    compareText(read.label(a), read.label(b)) ||
    compareCodePoints(read.identity(a), read.identity(b))
  const byPendingDeletion = read.pendingDeletionRank
    ? (a: Row, b: Row): number =>
        comparePendingDeletion(read.pendingDeletionRank!(a), read.pendingDeletionRank!(b))
    : () => 0
  return (a, b) => {
    // Marked-for-deletion rows always sink; every other comparator runs inside the non-pending set.
    const pending = byPendingDeletion(a, b)
    if (pending !== 0) {
      return pending
    }
    switch (sortBy) {
      case 'name':
        return byLabel(a, b)
      case 'smart':
        return read.compareSmart(a, b) || byLabel(a, b)
      case 'recent':
        return read.recentActivity(b) - read.recentActivity(a) || byLabel(a, b)
      case 'repo':
        return compareText(read.repoLabel(a), read.repoLabel(b)) || byLabel(a, b)
      case 'manual':
        return compareManualRank(read.manualRank(a), read.manualRank(b)) || byLabel(a, b)
    }
  }
}
