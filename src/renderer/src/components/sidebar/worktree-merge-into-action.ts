import type { useAppStore } from '@/store'
import type { Repo } from '../../../../shared/repo-types'
import type { Worktree } from '../../../../shared/worktree/types'
import { activateAndRevealWorktree } from '@/lib/worktree-activation'
import { branchDisplayName } from './WorktreeCardHelpers'
import { mergeRuntimeGit, commitRuntimeGit } from '@/runtime/runtime-git-sync-client'
import { stageRuntimeGitWorktreeScope } from '@/runtime/runtime-git-working-tree-client'
import { getRuntimeGitStatus } from '@/runtime/runtime-git-status-client'
import { resolveGitOperationTarget, tryResolveGitOperationTarget } from '@/store/slices/editor/actions/git-operation-target'
import { getRuntimeGitScope } from '@/runtime/runtime-git-client-context'
import { getCommitMessageModelDiscoveryHostKeyForScope } from '../../../../shared/commit-message-host-key'
import { resolveSourceControlAiForOperation } from '../../../../shared/source-control-ai'
import { findRepoForHost } from '@/store/slices/repo-host-identity'
import { translate } from '@/i18n/i18n'
import { toast } from 'sonner'
import type { ConfirmMergeIntoMergeResult, ConfirmMergeIntoResult } from './ConfirmMergeIntoDialog'
import { runMergeCleanupDelete } from './ConfirmMergeIntoDialog'
import { getMergeTargetCandidates } from './merge-target-candidates'
import {
  getAllWorktreesFromState,
  getWorktreeMapFromState,
  getWorktreeOnHostFromState
} from '@/store/selectors'

type MergeArgs = {
  getState: () => ReturnType<typeof useAppStore.getState>
  openModal: ReturnType<typeof useAppStore.getState>['openModal']
  repo: Repo | null | undefined
  setMenuOpenState: (open: boolean) => void
  updateWorktreeMeta: ReturnType<typeof useAppStore.getState>['updateWorktreeMeta']
  worktree: Worktree
}

async function runMergeCleanup(result: ConfirmMergeIntoMergeResult, args: MergeArgs): Promise<void> {
  const targetWorktree = getWorktreeOnHostFromState(
    args.getState(),
    result.target.id,
    result.target.hostId
  )
  if (!targetWorktree) {
    toast.error(
      translate(
        'auto.components.sidebar.WorktreeContextMenu.mergeTargetMissing',
        'The merge target is no longer available.'
      )
    )
    return
  }
  const childBranch = args.worktree.branch
  const target = resolveGitOperationTarget(args.getState(), targetWorktree.id)
  try {
    // Commit the child's pending changes first, so the merge picks them up.
    if (result.commit) {
      const childTarget = resolveGitOperationTarget(args.getState(), args.worktree.id)
      const status = await getRuntimeGitStatus(
        {
          target: childTarget,
          worktreeId: args.worktree.id,
          worktreePath: args.worktree.path,
          connectionId: args.repo?.connectionId ?? undefined
        },
        { includeLineStats: false }
      )
      // A clean tree has nothing to commit; skip staging/committing instead of
      // erroring on an empty commit when the box was checked without changes.
      // A read failure means the tree state is unknown, so do not skip.
      if (status.entries.length > 0 || status.readError) {
        const message = result.commitMessage.trim()
        if (message) {
          await stageRuntimeGitWorktreeScope(
            {
              target: childTarget,
              worktreeId: args.worktree.id,
              worktreePath: args.worktree.path,
              connectionId: args.repo?.connectionId ?? undefined
            },
            'all'
          )
          const committed = await commitRuntimeGit(
            {
              target: childTarget,
              worktreeId: args.worktree.id,
              worktreePath: args.worktree.path,
              connectionId: args.repo?.connectionId ?? undefined
            },
            message
          )
          if (!committed.success) {
            toast.error(
              translate(
                'auto.components.sidebar.WorktreeContextMenu.mergeCommitFailed',
                'Commit failed: {{message}}',
                { message: committed.error ?? 'Unknown error' }
              )
            )
            return
          }
        }
      }
    }
    await mergeRuntimeGit(
      {
        target,
        worktreeId: targetWorktree.id,
        worktreePath: targetWorktree.path,
        connectionId: args.repo?.connectionId ?? undefined
      },
      childBranch
    )
    toast.success(
      translate(
        'auto.components.sidebar.WorktreeContextMenu.mergeIntoTargetSuccess',
        'Merged {{branch}} into {{target}}.',
        { branch: branchDisplayName(childBranch), target: targetWorktree.displayName }
      )
    )
    if (result.markPendingDeletion) {
      const pending = await args.updateWorktreeMeta(
        args.worktree.id,
        { pendingDeletionAt: Date.now() },
        { executionHostId: args.worktree.hostId ?? 'local' }
      )
      if (!pending.ok) {
        toast.error(
          translate(
            'auto.components.sidebar.WorktreeContextMenu.mergeMarkPendingFailed',
            'Merge succeeded, but this workspace could not be marked for deletion.'
          )
        )
      }
    }
    if (result.deleteChildAfter) {
      const deleted = await runMergeCleanupDelete(
        {
          id: args.worktree.id,
          instanceId: args.worktree.instanceId,
          hostId: args.worktree.hostId
        },
        result.deleteLinkedWork
      )
      if (deleted) {
        toast.success(
          translate(
            'auto.components.sidebar.WorktreeContextMenu.mergeDeletedChild',
            'Deleted {{name}}.',
            { name: args.worktree.displayName }
          )
        )
      }
    }
  } catch (error) {
    let conflicted = false
    try {
      const operation = await window.api.git.conflictOperation({
        worktreePath: targetWorktree.path,
        connectionId: args.repo?.connectionId ?? undefined
      })
      conflicted = operation === 'merge'
    } catch {
      // Conflict probe failure falls through to the generic error toast.
    }
    if (conflicted) {
      activateAndRevealWorktree(targetWorktree.id, { navigationIntent: 'user-open' })
      const state = args.getState()
      state.setRightSidebarTab('source-control')
      state.setRightSidebarOpen(true)
      toast.warning(
        translate(
          'auto.components.sidebar.WorktreeContextMenu.mergeIntoTargetConflicts',
          'Merge has conflicts. Resolve them in {{target}}.',
          { target: targetWorktree.displayName }
        )
      )
      return
    }
    const message = error instanceof Error ? error.message : String(error)
    toast.error(
      translate(
        'auto.components.sidebar.WorktreeContextMenu.mergeIntoTargetFailed',
        'Merge failed: {{message}}',
        { message }
      )
    )
  }
}

/** Opens the merge dialog with every valid target, the chosen one first, then runs the merge on confirm. */
export function openMergeIntoDialog(targetWorktree: Worktree, args: MergeArgs): void {
  const childBranch = args.worktree.branch
  if (!childBranch) {
    return
  }
  args.setMenuOpenState(false)
  const state = args.getState()
  const allWorktrees = getAllWorktreesFromState(state)
  const worktreeMap = getWorktreeMapFromState(state)
  const parentWorktreeId = state.worktreeLineageById[args.worktree.id]?.parentWorktreeId ?? null
  const parentWorktree = parentWorktreeId ? worktreeMap.get(parentWorktreeId) ?? null : null
  const candidates = getMergeTargetCandidates({
    child: args.worktree,
    parentWorktree,
    worktrees: allWorktrees,
    lineageById: state.worktreeLineageById
  })
  const candidateWorktrees = candidates.map((candidate) => candidate.worktree)
  const orderedTargets = [
    ...candidateWorktrees.filter((worktree) => worktree.id === targetWorktree.id),
    ...candidateWorktrees.filter((worktree) => worktree.id !== targetWorktree.id)
  ]
  const uniqueTargets = Array.from(
    new Map(orderedTargets.map((worktree) => [worktree.id, worktree])).values()
  )

  const sourceControlAiResolvedParams = (() => {
    const state = args.getState()
    if (!state.settings) {
      return undefined
    }
    const repo = findRepoForHost(state.repos, args.worktree.repoId, {
      hostId: args.worktree.hostId,
      settings: state.settings
    })
    const childTarget = tryResolveGitOperationTarget(state, args.worktree.id)
    if (!childTarget) {
      return undefined
    }
    const scope = getRuntimeGitScope(childTarget, repo?.connectionId)
    const resolved = resolveSourceControlAiForOperation({
      settings: state.settings,
      repo,
      operation: 'commitMessage',
      discoveryHostKey: getCommitMessageModelDiscoveryHostKeyForScope(scope)
    })
    return resolved.ok ? resolved.value.params : undefined
  })()

  args.openModal('confirm-merge-into', {
    child: {
      id: args.worktree.id,
      instanceId: args.worktree.instanceId,
      hostId: args.worktree.hostId,
      repoId: args.worktree.repoId,
      path: args.worktree.path,
      displayName: args.worktree.displayName
    },
    targets: uniqueTargets.map((worktree) => ({
      id: worktree.id,
      ...(worktree.hostId ? { hostId: worktree.hostId } : {}),
      displayName: worktree.displayName,
      branch: worktree.branch
    })),
    defaultTargetId: targetWorktree.id,
    childBranch,
    ...(sourceControlAiResolvedParams ? { sourceControlAiResolvedParams } : {}),
    onResult: (result: ConfirmMergeIntoResult) => {
      if (result.kind !== 'merge') {
        return
      }
      void runMergeCleanup(result, args)
    }
  })
}
