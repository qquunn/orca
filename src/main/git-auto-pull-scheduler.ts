import type { ExecutionHostId } from '../shared/execution-host'
import { getRepoExecutionHostId } from '../shared/execution-host'
import { resolveGitRouteForHost } from './providers/execution-host-provider-dispatch'
import { isFolderRepo } from '../shared/repo-kind'
import { AUTO_PULL_INTERVAL_MINUTES } from '../shared/git-auto-pull'
import { getRepoMainWorktreeId } from '../shared/worktree/id'
import type { Store } from './persistence'
import type { OrcaRuntimeService } from './runtime/orca-runtime'

export const AUTO_PULL_SCHEDULER_TICK_MS = 60 * 1000

/** Repos with a non-off auto-pull interval, keyed by their default-branch worktree selector. */
export function selectAutoPullTargets(
  store: Store
): readonly { repoId: string; intervalMinutes: number }[] {
  const targets: { repoId: string; intervalMinutes: number }[] = []
  for (const repo of store.getRepos()) {
    if (isFolderRepo(repo)) {
      continue
    }
    const interval = AUTO_PULL_INTERVAL_MINUTES[repo.autoPullInterval ?? 'off']
    if (interval == null) {
      continue
    }
    targets.push({ repoId: repo.id, intervalMinutes: interval })
  }
  return targets
}

export function scheduleAutoPull(args: {
  store: Store
  runtime: OrcaRuntimeService
  isQuitting?: () => boolean
  tickMs?: number
}): () => void {
  const { store, runtime, isQuitting } = args
  const tickMs = args.tickMs ?? AUTO_PULL_SCHEDULER_TICK_MS
  // Next-due minute per repo id; the clock is the wall minute so all repos share one cadence.
  const nextDueByRepoId = new Map<string, number>()

  const tick = (): void => {
    if (isQuitting?.()) {
      return
    }
    const now = Date.now()
    for (const target of selectAutoPullTargets(store)) {
      const due = nextDueByRepoId.get(target.repoId) ?? now
      if (now < due) {
        continue
      }
      nextDueByRepoId.set(target.repoId, now + target.intervalMinutes * 60 * 1000)
      void runAutoPull(store, runtime, target.repoId).catch((error) => {
        console.warn(`[git] Auto-pull failed for ${target.repoId}:`, error)
      })
    }
  }

  const timer = setInterval(tick, tickMs)
  timer.unref?.()
  return () => clearInterval(timer)
}

async function runAutoPull(
  store: Store,
  runtime: OrcaRuntimeService,
  repoId: string
): Promise<void> {
  const repo = store.getRepos().find((candidate) => candidate.id === repoId)
  if (!repo || isFolderRepo(repo)) {
    return
  }
  const hostId: ExecutionHostId = getRepoExecutionHostId(repo)
  // Never dial a host this process does not serve; runtime/ssh rows run on their own machine.
  const route = resolveGitRouteForHost(hostId)
  if (route.kind !== 'local') {
    return
  }
  // Fetch then fast-forward-only so local commits are never rewritten and conflicts surface rather than auto-merging.
  await runtime.fetchRuntimeGit(getRepoMainWorktreeId(repo))
  await runtime.fastForwardRuntimeGit(getRepoMainWorktreeId(repo))
}
