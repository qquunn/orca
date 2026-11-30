import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { getAllWorktreesFromState, getWorktreeOnHostFromState } from '@/store/selectors'
import { getWorkspaceDeleteLineage } from './workspace-delete-lineage'
import { getWorkspaceAttachments } from '../../../../shared/workspace-attachments'
import { translate } from '@/i18n/i18n'
import { toast } from 'sonner'
import { Sparkles, LoaderCircle } from 'lucide-react'
import { generateRuntimeCommitMessage } from '@/runtime/runtime-git-generation-client'
import { resolveGitOperationTarget } from '@/store/slices/editor/actions/git-operation-target'
import { branchDisplayName } from './WorktreeCardHelpers'
import type { ResolvedSourceControlAiGenerationParams } from '../../../../shared/source-control-ai'
import type { Worktree } from '../../../../shared/worktree/types'

export type ConfirmMergeIntoMergeResult = {
  kind: 'merge'
  target: { id: string; hostId?: Worktree['hostId'] }
  commit: boolean
  commitMessage: string
  markPendingDeletion: boolean
  deleteChildAfter: boolean
  deleteLinkedWork: boolean
}

export type ConfirmMergeIntoResult =
  | ConfirmMergeIntoMergeResult
  | { kind: 'cancelled' }

/** Data `openModal('confirm-merge-into', …)` carries; the opener resolves it before merging. */
export type ConfirmMergeIntoModalData = {
  child: Pick<Worktree, 'id' | 'instanceId' | 'hostId' | 'repoId' | 'path' | 'displayName'>
  targets: readonly { id: string; hostId?: Worktree['hostId']; displayName: string; branch: string }[]
  defaultTargetId?: string | null
  childBranch: string
  /** Resolved Source Control AI params; presence enables AI commit-message generation. */
  sourceControlAiResolvedParams?: ResolvedSourceControlAiGenerationParams
  onResult: (result: ConfirmMergeIntoResult) => void
}

const hasStringId = (value: unknown): value is { id: string } =>
  typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'string'

const isOptionalString = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string'

const isExecutionHostId = (value: string | undefined): value is Worktree['hostId'] =>
  value === undefined ||
  value === 'local' ||
  value.startsWith('ssh:') ||
  value.startsWith('runtime:')

function readTarget(value: unknown): { id: string; hostId?: Worktree['hostId']; displayName: string; branch: string } | null {
  if (!hasStringId(value)) {
    return null
  }
  const candidate = value as { id: string; hostId?: unknown; displayName?: unknown; branch?: unknown }
  if (
    !isOptionalString(candidate.hostId) ||
    typeof candidate.displayName !== 'string' ||
    typeof candidate.branch !== 'string'
  ) {
    return null
  }
  return {
    id: candidate.id,
    ...(isExecutionHostId(candidate.hostId) ? { hostId: candidate.hostId } : {}),
    displayName: candidate.displayName,
    branch: candidate.branch
  }
}

export { runMergeCleanupDelete } from './worktree-merge-cleanup-delete'

export function ConfirmMergeIntoDialog(): React.JSX.Element | null {
  const activeModal = useAppStore((s) => s.activeModal)
  const modalData = useAppStore((s) => s.modalData)
  const closeModal = useAppStore((s) => s.closeModal)
  const [targetId, setTargetId] = useState('')
  const [commit, setCommit] = useState(true)
  const [commitMessage, setCommitMessage] = useState('')
  const [generating, setGenerating] = useState(false)
  const [markPendingDeletion, setMarkPendingDeletion] = useState(true)
  const [deleteChildAfter, setDeleteChildAfter] = useState(false)
  const [deleteLinkedWork, setDeleteLinkedWork] = useState(true)
  const resultRef = useRef<ConfirmMergeIntoResult | null>(null)
  const generatingRef = useRef(false)

  const data = useMemo(() => {
    if (activeModal !== 'confirm-merge-into') {
      return null
    }
    const raw = modalData as Partial<ConfirmMergeIntoModalData> | Record<string, unknown>
    if (
      hasStringId(raw.child) &&
      isOptionalString((raw.child as ConfirmMergeIntoModalData['child']).instanceId) &&
      isOptionalString((raw.child as ConfirmMergeIntoModalData['child']).hostId) &&
      typeof (raw.child as ConfirmMergeIntoModalData['child']).repoId === 'string' &&
      typeof (raw.child as ConfirmMergeIntoModalData['child']).path === 'string' &&
      typeof (raw.child as ConfirmMergeIntoModalData['child']).displayName === 'string' &&
      Array.isArray(raw.targets) &&
      raw.targets.every(readTarget) &&
      typeof raw.childBranch === 'string' &&
      typeof raw.onResult === 'function'
    ) {
      return raw as ConfirmMergeIntoModalData
    }
    return null
  }, [activeModal, modalData])

  const isOpen = data !== null

  const targets = useMemo(
    () =>
      data
        ? data.targets
            .map(readTarget)
            .filter((t): t is NonNullable<ReturnType<typeof readTarget>> => t !== null)
        : [],
    [data]
  )

  const selectedTarget =
    targets.find((t) => t.id === targetId) ??
    targets.find((t) => t.id === data?.defaultTargetId) ??
    targets[0] ??
    null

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

  const commitMessageRequired = commit && commitMessage.trim().length === 0

  // Seed the commit message from the child worktree's note once, so a user's
  // creation note becomes the default merge commit message instead of an empty field.
  useEffect(() => {
    if (!data) {
      return
    }
    const note = getWorktreeOnHostFromState(
      useAppStore.getState(),
      data.child.id,
      data.child.hostId
    )?.comment?.trim()
    if (note) {
      setCommitMessage(note)
    }
  }, [data])

  const generateCommitMessage = useCallback(async (): Promise<void> => {
    if (generatingRef.current || !data?.sourceControlAiResolvedParams) {
      return
    }
    generatingRef.current = true
    setGenerating(true)
    try {
      const state = useAppStore.getState()
      const target = resolveGitOperationTarget(state, data.child.id)
      const result = await generateRuntimeCommitMessage(
        {
          target,
          worktreeId: data.child.id,
          worktreePath: data.child.path,
          connectionId: state.repos.find((repo) => repo.id === data.child.repoId)?.connectionId ?? undefined
        },
        { sourceControlAiResolvedParams: data.sourceControlAiResolvedParams }
      )
      if (result.success) {
        setCommitMessage(result.message)
      } else {
        toast.error(
          translate(
            'auto.components.sidebar.ConfirmMergeIntoDialog.generateFailed',
            'Could not generate a commit message: {{message}}',
            { message: result.error }
          )
        )
      }
    } catch (error) {
      toast.error(
        translate(
          'auto.components.sidebar.ConfirmMergeIntoDialog.generateFailed',
          'Could not generate a commit message: {{message}}',
          { message: error instanceof Error ? error.message : String(error) }
        )
      )
    } finally {
      generatingRef.current = false
      setGenerating(false)
    }
  }, [data])

  const finish = useCallback(
    (result: ConfirmMergeIntoResult): void => {
      if (resultRef.current) {
        return
      }
      resultRef.current = result
      data?.onResult(result)
      closeModal()
    },
    [data, closeModal]
  )

  if (!data || !selectedTarget) {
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
                child: data.child.displayName,
                target: selectedTarget.displayName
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
          <label className="flex items-center gap-2 text-sm">
            <span className="shrink-0 text-muted-foreground">
              {translate('auto.components.sidebar.ConfirmMergeIntoDialog.target', 'Into')}
            </span>
            <Select value={selectedTarget.id} onValueChange={setTargetId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={selectedTarget.displayName} />
              </SelectTrigger>
              <SelectContent>
                {targets.map((target) => (
                  <SelectItem key={target.id} value={target.id}>
                    {target.displayName} · {branchDisplayName(target.branch)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={commit}
              onCheckedChange={(checked) => setCommit(checked === true)}
            />
            <span className="min-w-0">
              {translate(
                'auto.components.sidebar.ConfirmMergeIntoDialog.commitChanges',
                'Commit pending changes before merging'
              )}
            </span>
          </label>
          {commit ? (
            <div className="pl-7 space-y-1.5">
              <Input
                value={commitMessage}
                onChange={(event) => setCommitMessage(event.target.value)}
                required
                aria-invalid={commitMessageRequired}
                placeholder={translate(
                  'auto.components.sidebar.ConfirmMergeIntoDialog.commitMessage',
                  'Commit message'
                )}
              />
              {data.sourceControlAiResolvedParams ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void generateCommitMessage()}
                  disabled={generating}
                  className="h-7 gap-1 text-xs"
                >
                  {generating ? (
                    <LoaderCircle className="size-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="size-3.5" />
                  )}
                  {translate(
                    'auto.components.sidebar.ConfirmMergeIntoDialog.generateMessage',
                    'Generate with AI'
                  )}
                </Button>
              ) : null}
            </div>
          ) : null}

          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={markPendingDeletion}
              onCheckedChange={(checked) => setMarkPendingDeletion(checked === true)}
            />
            <span className="min-w-0">
              {translate(
                'auto.components.sidebar.ConfirmMergeIntoDialog.markPendingDeletion',
                'Mark for deletion (removed automatically later)'
              )}
            </span>
          </label>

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
            disabled={commitMessageRequired || generating}
            onClick={() =>
              finish({
                kind: 'merge',
                target: { id: selectedTarget.id, ...(selectedTarget.hostId ? { hostId: selectedTarget.hostId } : {}) },
                commit,
                commitMessage: commitMessage.trim(),
                markPendingDeletion,
                deleteChildAfter,
                deleteLinkedWork
              })
            }
          >
            {translate('auto.components.sidebar.ConfirmMergeIntoDialog.confirm', 'Merge')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
