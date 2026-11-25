import { useCallback } from 'react'
import type { useAppStore } from '@/store'
import type { Repo } from '../../../../shared/repo-types'
import { getRepoExecutionHostId } from '../../../../shared/execution-host'
import type { WorkspaceStatusDefinition, Worktree } from '../../../../shared/worktree/types'
import {
  createWorktreeContextMenuDeleteIntent,
  deferWorktreeContextMenuDeleteIntent
} from './worktree-context-menu-delete-intent'
import { runSleepWorktrees } from './sleep-worktree-flow'
import { collectTwinHostsAlsoSlept } from './sleep-twin-confirmation'
import { activateAndRevealWorktree } from '@/lib/worktree-activation'
import { resolveWorktreeDisplayName } from '@/lib/worktree-default-display-name'
import { branchDisplayName } from './WorktreeCardHelpers'
import { formatClipboardFilePath } from '@/lib/clipboard-file-path'
import { getWorktreeRowLocalPathOpenOwner } from '@/lib/worktree-row-open-in-owner'
import { VIRTUALIZED_SCROLL_ANCHOR_RECORD_EVENT } from '@/hooks/useVirtualizedScrollAnchor'
import {
  planWorkspaceStatusAssignment,
  preserveDeleteSiblingPosition
} from './worktree-context-menu-policy'
import { mergeRuntimeGit } from '@/runtime/runtime-git-sync-client'
import { resolveGitOperationTarget } from '@/store/slices/editor/actions/git-operation-target'
import { translate } from '@/i18n/i18n'
import { toast } from 'sonner'
import type { ConfirmMergeIntoMergeResult, ConfirmMergeIntoResult } from './ConfirmMergeIntoDialog'
import { runMergeCleanupDelete } from './ConfirmMergeIntoDialog'

export function useWorktreeContextMenuCommands(args: {
  activeContextWorktrees: readonly Worktree[]
  batchDeleteWorktrees: readonly Worktree[]
  createGroupDialogActiveRef: React.MutableRefObject<boolean>
  createProjectGroup: ReturnType<typeof useAppStore.getState>['createProjectGroup']
  folderWorkspaceId: string | null
  getState: () => ReturnType<typeof useAppStore.getState>
  isMultiContext: boolean
  moveProjectToGroup: ReturnType<typeof useAppStore.getState>['moveProjectToGroup']
  onAssignWorkspaceStatus?: (worktreeIds: readonly string[], status: string) => void
  openModal: ReturnType<typeof useAppStore.getState>['openModal']
  repo: Repo | null | undefined
  scopeRef: React.RefObject<HTMLDivElement | null>
  setCreateGroupDialogOpen: (open: boolean) => void
  setMenuOpenState: (open: boolean) => void
  setWorkspaceUnreadByUser: ReturnType<typeof useAppStore.getState>['setWorkspaceUnreadByUser']
  setWorktreesPinnedAndReveal: ReturnType<
    typeof useAppStore.getState
  >['setWorktreesPinnedAndReveal']
  sleepableWorktrees: readonly Worktree[]
  subtreeSleepableWorktrees: readonly Worktree[]
  updateWorktreeMeta: ReturnType<typeof useAppStore.getState>['updateWorktreeMeta']
  validParentWorktreeId: string | null
  worktree: Worktree
  statusesForWorktree: (worktree: Worktree) => readonly WorkspaceStatusDefinition[]
}) {
  const handleCopyPath = useCallback(() => {
    const owner = getWorktreeRowLocalPathOpenOwner(
      args.getState(),
      args.worktree,
      args.repo?.connectionId
    )
    window.api.ui.writeClipboardText(formatClipboardFilePath(args.worktree.path, owner))
  }, [args])
  const handleCopyName = useCallback(() => {
    window.api.ui.writeClipboardText(resolveWorktreeDisplayName(args.worktree))
  }, [args])
  const handleToggleRead = useCallback(() => {
    args.setWorkspaceUnreadByUser(
      args.worktree.id,
      !args.worktree.isUnread,
      args.worktree.hostId ?? 'local'
    )
  }, [args])
  const handleTogglePin = useCallback(() => {
    args.setWorktreesPinnedAndReveal([args.worktree], !args.worktree.isPinned)
  }, [args])
  const handleCreateGroupFromRepo = useCallback(() => {
    if (!args.repo) {
      return
    }
    args.createGroupDialogActiveRef.current = true
    args.setCreateGroupDialogOpen(true)
  }, [args])
  const handleCreateGroupDialogOpenChange = useCallback(
    (open: boolean) => {
      args.createGroupDialogActiveRef.current = open
      args.setCreateGroupDialogOpen(open)
    },
    [args]
  )
  const handleSubmitNewProjectGroup = useCallback(
    async (name: string) => {
      if (!args.repo) {
        return
      }
      const group = await args.createProjectGroup(name, getRepoExecutionHostId(args.repo))
      if (group) {
        await args.moveProjectToGroup(args.repo, group.id)
      }
    },
    [args]
  )
  const handleMoveProjectToGroup = useCallback(
    (groupId: string) => {
      if (!args.repo || args.repo.projectGroupId === groupId) {
        return
      }
      void args.moveProjectToGroup(args.repo, groupId)
    },
    [args]
  )
  const handleRemoveProjectFromGroup = useCallback(() => {
    if (args.repo) {
      void args.moveProjectToGroup(args.repo, null)
    }
  }, [args])
  const handleAssignWorkspaceStatus = useCallback(
    (status: string) => {
      args.setMenuOpenState(false)
      const plan = planWorkspaceStatusAssignment(
        args.activeContextWorktrees,
        status,
        args.statusesForWorktree,
        Boolean(args.onAssignWorkspaceStatus)
      )
      if (plan.kind === 'board-sync') {
        args.onAssignWorkspaceStatus?.(plan.worktreeIds, status)
        return
      }
      const localWriteIds = new Set(plan.localWriteIds)
      void Promise.all(
        args.activeContextWorktrees
          .filter((worktree) => localWriteIds.has(worktree.id))
          .map((worktree) =>
            args.updateWorktreeMeta(
              worktree.id,
              { workspaceStatus: status },
              { executionHostId: worktree.hostId ?? 'local' }
            )
          )
      )
    },
    [args]
  )
  const handleRename = useCallback(() => {
    args.openModal('edit-meta', {
      worktreeId: args.worktree.id,
      repoId: args.worktree.repoId,
      executionHostId: args.worktree.hostId,
      currentDisplayName: args.worktree.displayName,
      currentIssue: args.worktree.linkedIssue,
      currentPR: args.worktree.linkedPR,
      currentComment: args.worktree.comment,
      focus: 'displayName'
    })
  }, [args])
  const sleepWorktreesAfterMenuClose = useCallback(
    (worktrees: readonly Worktree[]) => {
      args.setMenuOpenState(false)
      const worktreeIds = worktrees.map((worktree) => worktree.id)
      // Why confirm: a twin's copies share one id, so this also sleeps copies the user didn't pick.
      const hostIds = collectTwinHostsAlsoSlept(args.getState(), worktrees)
      if (hostIds.length > 0) {
        args.openModal('confirm-sleep-twin', { worktreeIds, hostIds })
        return
      }
      window.setTimeout(() => void runSleepWorktrees(worktreeIds), 50)
    },
    [args]
  )
  const handleCloseTerminals = useCallback(() => {
    sleepWorktreesAfterMenuClose(args.sleepableWorktrees)
  }, [args.sleepableWorktrees, sleepWorktreesAfterMenuClose])
  const handleSleepSubtree = useCallback(() => {
    sleepWorktreesAfterMenuClose(args.subtreeSleepableWorktrees)
  }, [args.subtreeSleepableWorktrees, sleepWorktreesAfterMenuClose])
  const handleDelete = useCallback(() => {
    const restoreSidebarPosition = preserveDeleteSiblingPosition(args.scopeRef.current)
    args.scopeRef.current
      ?.closest('[data-worktree-sidebar]')
      ?.dispatchEvent(new Event(VIRTUALIZED_SCROLL_ANCHOR_RECORD_EVENT))
    const intent = createWorktreeContextMenuDeleteIntent({
      worktree: args.worktree,
      batchDeleteWorktrees: args.batchDeleteWorktrees,
      isMultiContext: args.isMultiContext,
      ...(args.folderWorkspaceId ? { folderWorkspaceId: args.folderWorkspaceId } : {})
    })
    deferWorktreeContextMenuDeleteIntent(intent, restoreSidebarPosition)
    args.setMenuOpenState(false)
  }, [args])
  const handleOpenParent = useCallback(() => {
    if (args.validParentWorktreeId) {
      activateAndRevealWorktree(args.validParentWorktreeId, { navigationIntent: 'user-open' })
    }
  }, [args.validParentWorktreeId])
  const performMergeIntoTarget = useCallback(
    async (targetWorktree: Worktree, childBranch: string, result: ConfirmMergeIntoMergeResult) => {
      const target = resolveGitOperationTarget(args.getState(), targetWorktree.id)
      try {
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
    },
    [args]
  )

  const handleMergeIntoTarget = useCallback(
    (targetWorktree: Worktree) => {
      const childBranch = args.worktree.branch
      if (!childBranch) {
        return
      }
      args.setMenuOpenState(false)
      args.openModal('confirm-merge-into', {
        child: {
          id: args.worktree.id,
          instanceId: args.worktree.instanceId,
          hostId: args.worktree.hostId
        },
        target: { id: targetWorktree.id, hostId: targetWorktree.hostId },
        childName: args.worktree.displayName,
        targetName: targetWorktree.displayName,
        childBranch,
        onResult: (result: ConfirmMergeIntoResult) => {
          if (result.kind !== 'merge') {
            return
          }
          void performMergeIntoTarget(targetWorktree, childBranch, result)
        }
      })
    },
    [args, performMergeIntoTarget]
  )
  return {
    handleAssignWorkspaceStatus,
    handleCloseTerminals,
    handleCopyName,
    handleCopyPath,
    handleCreateGroupDialogOpenChange,
    handleCreateGroupFromRepo,
    handleDelete,
    handleMergeIntoTarget,
    handleMoveProjectToGroup,
    handleOpenParent,
    handleRemoveProjectFromGroup,
    handleRename,
    handleSleepSubtree,
    handleSubmitNewProjectGroup,
    handleTogglePin,
    handleToggleRead
  }
}
