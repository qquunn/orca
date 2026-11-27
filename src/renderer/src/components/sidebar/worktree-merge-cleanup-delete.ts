import { useAppStore } from '@/store'
import { getWorktreeOnHostFromState } from '@/store/selectors'
import { collectRemovalUnsavedFiles } from '@/components/editor/removal-unsaved-editor-files'
import { runWorktreeDeletesInParallel } from './delete-worktree-flow'
import { getWorkspaceAttachments } from '../../../../shared/workspace-attachments'
import { buildWorkspaceAttachmentEdits } from './worktree-attachment-editing'
import type { Worktree } from '../../../../shared/worktree/types'

/** Runs after a successful merge: clears linked work items, then deletes the child worktree. */
export async function runMergeCleanupDelete(
  child: Pick<Worktree, 'id' | 'instanceId' | 'hostId'>,
  deleteLinkedWork: boolean
): Promise<boolean> {
  const state = useAppStore.getState()
  const current = getWorktreeOnHostFromState(state, child.id, child.hostId)
  if (!current || current.isMainWorktree) {
    return false
  }
  if (child.instanceId && current.instanceId !== child.instanceId) {
    return false
  }
  if (deleteLinkedWork) {
    const items = getWorkspaceAttachments(current)
    if (items.length > 0) {
      const result = await state.updateWorktreeMeta(
        current.id,
        buildWorkspaceAttachmentEdits({ initial: items, draft: [] }),
        {
          executionHostId: current.hostId ?? 'local'
        }
      )
      if (!result.ok) {
        return false
      }
    }
  }
  if (collectRemovalUnsavedFiles(useAppStore.getState, [current]).length > 0) {
    return false
  }
  const deleted = await runWorktreeDeletesInParallel([current])
  return deleted.length > 0
}
