import React, { useMemo, useRef, useState } from 'react'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { getAllWorktreesFromState, getWorktreeOnHostFromState } from '@/store/selectors'
import { getWorkspaceDeleteLineage } from './workspace-delete-lineage'
import { collectRemovalUnsavedFiles } from '@/components/editor/removal-unsaved-editor-files'
import { runWorktreeDeletesInParallel } from './delete-worktree-flow'
import { getWorkspaceAttachments } from '../../../../shared/workspace-attachments'
import { buildWorkspaceAttachmentEdits } from './worktree-attachment-editing'
import { translate } from '@/i18n/i18n'
import { branchDisplayName } from './WorktreeCardHelpers'
import type { Worktree } from '../../../../shared/worktree/types'

export type ConfirmMergeIntoMergeResult = {
  kind: 'merge'
  deleteChildAfter: boolean
  deleteLinkedWork: boolean
}

export type ConfirmMergeIntoResult = ConfirmMergeIntoMergeResult | { kind: 'cancelled' }

/** Data `openModal('confirm-merge-into', …)` carries; the opener resolves it before merging. */
export type ConfirmMergeIntoModalData = {
  child: Pick<Worktree, 'id' | 'instanceId' | 'hostId'>
  target: Pick<Worktree, 'id' | 'hostId'>
  childName: string
  targetName: string
  childBranch: string
  onResult: (result: ConfirmMergeIntoResult) => void
}

const hasStringId = (value: unknown): value is { id: string } =>
  typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'string'

// `instanceId`/`hostId` are optional on Worktree while legacy rows migrate.
const isOptionalString = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string'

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
  // Deletion confirmation already happened; unsaved text still blocks the removal rather than discarding it.
  if (collectRemovalUnsavedFiles(useAppStore.getState, [current]).length > 0) {
    return false
  }
  const deleted = await runWorktreeDeletesInParallel([current])
  return deleted.length > 0
}

export function ConfirmMergeIntoDialog(): React.JSX.Element | null {
  const activeModal = useAppStore((s) => s.activeModal)
  const modalData = useAppStore((s) => s.modalData)
  const closeModal = useAppStore((s) => s.closeModal)
  const [deleteChildAfter, setDeleteChildAfter] = useState(false)
  const [deleteLinkedWork, setDeleteLinkedWork] = useState(true)
  const resultRef = useRef<ConfirmMergeIntoResult | null>(null)

  const data = useMemo(() => {
    if (activeModal !== 'confirm-merge-into') {
      return null
    }
    const raw = modalData as Partial<ConfirmMergeIntoModalData> | Record<string, unknown>
    if (
      hasStringId(raw.child) &&
      isOptionalString((raw.child as ConfirmMergeIntoModalData['child']).instanceId) &&
      isOptionalString((raw.child as ConfirmMergeIntoModalData['child']).hostId) &&
      hasStringId(raw.target) &&
      isOptionalString((raw.target as ConfirmMergeIntoModalData['target']).hostId) &&
      typeof raw.childName === 'string' &&
      typeof raw.targetName === 'string' &&
      typeof raw.childBranch === 'string' &&
      typeof raw.onResult === 'function'
    ) {
      return raw as ConfirmMergeIntoModalData
    }
    return null
  }, [activeModal, modalData])

  const isOpen = data !== null

  // Read current child state on open so the checkbox reflects reality after the menu closed.
  const childNow = data
    ? getWorktreeOnHostFromState(useAppStore.getState(), data.child.id, data.child.hostId)
    : null

  const canDeleteChild = useMemo(() => {
    if (!data || !childNow) {
      return false
    }
    if (
      childNow.isMainWorktree ||
      (data.child.instanceId && childNow.instanceId !== data.child.instanceId)
    ) {
      return false
    }
    const state = useAppStore.getState()
    const lineage = getWorkspaceDeleteLineage(
      childNow,
      getAllWorktreesFromState(state),
      state.worktreeLineageById
    )
    return lineage.descendants.length === 0
  }, [childNow, data])

  const hasLinkedWork = useMemo(
    () => (childNow ? getWorkspaceAttachments(childNow).length > 0 : false),
    [childNow]
  )

  const finish = (result: ConfirmMergeIntoResult): void => {
    if (resultRef.current) {
      return
    }
    resultRef.current = result
    data?.onResult(result)
    closeModal()
  }

  if (!data) {
    return null
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          finish({ kind: 'cancelled' })
        }
      }}
    >
      <DialogContent surface="security" className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm">
            {translate(
              'auto.components.sidebar.ConfirmMergeIntoDialog.title',
              'Merge {{child}} into {{target}}',
              {
                child: data.childName,
                target: data.targetName
              }
            )}
          </DialogTitle>
          <DialogDescription>
            {translate(
              'auto.components.sidebar.ConfirmMergeIntoDialog.description',
              '{{branch}} will be merged into the target workspace.',
              { branch: branchDisplayName(data.childBranch) }
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={deleteChildAfter}
              disabled={!canDeleteChild}
              onCheckedChange={(checked) => setDeleteChildAfter(checked === true)}
            />
            <span className="min-w-0">
              {translate(
                'auto.components.sidebar.ConfirmMergeIntoDialog.deleteChildAfter',
                'Delete the workspace after merging'
              )}
              {!canDeleteChild ? (
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {translate(
                    'auto.components.sidebar.ConfirmMergeIntoDialog.deleteChildUnavailable',
                    'This workspace cannot be deleted.'
                  )}
                </span>
              ) : null}
            </span>
          </label>
          {deleteChildAfter && hasLinkedWork ? (
            <div className="pl-7">
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={deleteLinkedWork}
                  onCheckedChange={(checked) => setDeleteLinkedWork(checked === true)}
                />
                <span className="min-w-0">
                  {translate(
                    'auto.components.sidebar.ConfirmMergeIntoDialog.deleteLinkedWork',
                    'Also delete its linked work items'
                  )}
                </span>
              </label>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => finish({ kind: 'cancelled' })}>
            {translate('auto.components.sidebar.ConfirmMergeIntoDialog.cancel', 'Cancel')}
          </Button>
          <Button
            onClick={() =>
              finish({ kind: 'merge', deleteChildAfter, deleteLinkedWork: deleteLinkedWork })
            }
          >
            {translate('auto.components.sidebar.ConfirmMergeIntoDialog.confirm', 'Merge')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
