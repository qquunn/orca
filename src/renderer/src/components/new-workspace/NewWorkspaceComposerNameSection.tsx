import React from 'react'
import { AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import SmartWorkspaceNameField from '@/components/new-workspace/SmartWorkspaceNameField'
import { cn } from '@/lib/utils'
import {
  TEXT_CONTROL_PASTE_DIRECT_MAX_BYTES,
  measureTextControlPasteByteLength,
  pasteTextIntoTextControl,
  shouldHandleTextControlPaste
} from '@/lib/text-control-paste'
import { translate } from '@/i18n/i18n'
import { shouldShowComposerBaseRefPicker } from './base-ref-picker-visibility'
import { ComposerBaseRefPicker } from './ComposerBaseRefPicker'
import { ComposerBranchChoice } from './ComposerBranchChoice'
import type { NewWorkspaceComposerCardProps } from './new-workspace-composer-card-props'

type NewWorkspaceComposerNameSectionProps = Pick<
  NewWorkspaceComposerCardProps,
  | 'nameInputRef'
  | 'eligibleRepos'
  | 'selectedRepo'
  | 'repoId'
  | 'onRepoChange'
  | 'name'
  | 'onNameValueChange'
  | 'onSmartGitHubItemSelect'
  | 'onSmartGitLabItemSelect'
  | 'onSmartBranchSelect'
  | 'onSmartLinearIssueSelect'
  | 'onSmartJiraIssueSelect'
  | 'onOpenJiraSettings'
  | 'smartNameSelection'
  | 'onClearSmartNameSelection'
  | 'smartNameGitHubSourceContext'
  | 'smartNameJiraSourceContext'
  | 'selectedRepoRequiresConnection'
  | 'selectedRepoIsGit'
  | 'branchesEnabled'
  | 'repoBackedSourcesDisabled'
  | 'repoBackedSearchRepos'
  | 'allowSmartNameAddProject'
  | 'smartNameRepoSwitchTarget'
  | 'onSmartNameModeChange'
  | 'smartNameMode'
  | 'forkPushWarning'
  | 'canReuseSelectedBranch'
  | 'reuseSelectedBranch'
  | 'reuseEligibleBranch'
  | 'branchNameOverride'
  | 'onBranchNameOverrideChange'
  | 'onReuseSelectedBranchChange'
  | 'onOpenSelectedBranchWorkspace'
  | 'baseBranch'
  | 'onBaseBranchChange'
  | 'startFromResetHint'
  | 'note'
  | 'onNoteChange'
> & {
  onNamePlainEnter: () => void
}

export function NewWorkspaceComposerNameSection({
  nameInputRef,
  eligibleRepos,
  selectedRepo,
  repoId,
  onRepoChange,
  name,
  onNameValueChange,
  onSmartGitHubItemSelect,
  onSmartGitLabItemSelect,
  onSmartBranchSelect,
  onSmartLinearIssueSelect,
  onSmartJiraIssueSelect,
  onOpenJiraSettings,
  smartNameSelection,
  onClearSmartNameSelection,
  smartNameGitHubSourceContext,
  smartNameJiraSourceContext,
  selectedRepoRequiresConnection,
  selectedRepoIsGit,
  branchesEnabled = true,
  repoBackedSourcesDisabled = false,
  repoBackedSearchRepos,
  allowSmartNameAddProject = true,
  smartNameRepoSwitchTarget = 'project',
  onSmartNameModeChange,
  smartNameMode,
  onNamePlainEnter,
  forkPushWarning,
  canReuseSelectedBranch,
  reuseSelectedBranch,
  reuseEligibleBranch,
  branchNameOverride,
  onBranchNameOverrideChange,
  onReuseSelectedBranchChange,
  onOpenSelectedBranchWorkspace,
  baseBranch,
  onBaseBranchChange,
  startFromResetHint,
  note,
  onNoteChange
}: NewWorkspaceComposerNameSectionProps): React.JSX.Element {
  const showBaseRefPicker =
    Boolean(onBaseBranchChange) &&
    shouldShowComposerBaseRefPicker({
      selectedRepoIsGit,
      branchesEnabled,
      smartNameMode: smartNameMode ?? 'smart',
      smartNameSelectionKind: smartNameSelection?.kind ?? null
    })
  const handleNotePaste = React.useCallback((event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = event.clipboardData.getData('text/plain')
    const byteLengthMeasurement = measureTextControlPasteByteLength(text, {
      stopAfterBytes: TEXT_CONTROL_PASTE_DIRECT_MAX_BYTES
    })
    if (
      !byteLengthMeasurement.exceededLimit &&
      !shouldHandleTextControlPaste(text, { measuredByteLength: byteLengthMeasurement.byteLength })
    ) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    const textarea = event.currentTarget
    void pasteTextIntoTextControl(textarea, text, {
      source: 'clipboard',
      canContinue: (target) => target.ownerDocument.activeElement === target
    })
      .then((result) => {
        if (result.status === 'rejected' && result.reason === 'too-large') {
          toast.error(
            translate(
              'auto.components.NewWorkspaceComposerCard.notePasteTooLarge',
              'Paste is too large for the note field.'
            )
          )
        }
      })
      .catch(() => {})
  }, [])
  return (
    <div className="min-w-0 space-y-1" data-contextual-tour-target="workspace-creation-name">
      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">
          {translate('auto.components.NewWorkspaceComposerCard.f8728aa4f9', 'Note')}
        </label>
        <textarea
          data-workspace-note-input="true"
          value={note}
          onChange={(event) => onNoteChange(event.target.value)}
          onPaste={handleNotePaste}
          placeholder={translate(
            'auto.components.NewWorkspaceComposerCard.090cfedeb4',
            'Write a note'
          )}
          rows={1}
          className="w-full min-w-0 resize-none overflow-y-auto scrollbar-sleek rounded-md border border-input bg-transparent px-3 py-1.5 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [field-sizing:content] max-h-40"
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <label className="min-w-0 truncate text-xs font-medium text-muted-foreground">
          {selectedRepoIsGit
            ? translate('auto.components.NewWorkspaceComposerCard.ac3748dcda', 'Create From')
            : translate(
                'auto.components.NewWorkspaceComposerCard.0ee17638fe',
                'Workspace name'
              )}{' '}
          <span className="text-muted-foreground/70">
            {translate('auto.components.NewWorkspaceComposerCard.0c5d6a479c', '[Optional]')}
          </span>
        </label>
        {showBaseRefPicker && onBaseBranchChange ? (
          <ComposerBaseRefPicker
            repoId={repoId}
            baseBranch={baseBranch}
            onBaseBranchChange={onBaseBranchChange}
            resetHint={startFromResetHint}
            readOnly={selectedRepoRequiresConnection}
          />
        ) : null}
      </div>
      <SmartWorkspaceNameField
        inputRef={nameInputRef}
        repos={eligibleRepos}
        selectedRepo={selectedRepo}
        repoId={repoId}
        onRepoChange={onRepoChange}
        value={name}
        onValueChange={onNameValueChange}
        onGitHubItemSelect={onSmartGitHubItemSelect}
        onGitLabItemSelect={onSmartGitLabItemSelect}
        onBranchSelect={onSmartBranchSelect}
        onLinearIssueSelect={onSmartLinearIssueSelect}
        onJiraIssueSelect={onSmartJiraIssueSelect}
        onOpenJiraSettings={onOpenJiraSettings}
        selectedSource={smartNameSelection}
        onClearSelectedSource={onClearSmartNameSelection}
        githubSourceContext={smartNameGitHubSourceContext}
        jiraSourceContext={smartNameJiraSourceContext}
        disabled={selectedRepoRequiresConnection}
        disabledPlaceholder={translate(
          'auto.components.NewWorkspaceComposerCard.connectProjectFirst',
          'Connect this project first'
        )}
        textOnly={!selectedRepoIsGit}
        branchesEnabled={branchesEnabled}
        repoBackedSourcesDisabled={repoBackedSourcesDisabled}
        repoBackedSearchRepos={repoBackedSearchRepos}
        allowCrossRepoProjectAdd={allowSmartNameAddProject}
        crossRepoSwitchTarget={smartNameRepoSwitchTarget}
        onActiveSourceModeChange={onSmartNameModeChange}
        onPlainEnter={onNamePlainEnter}
      />
      {forkPushWarning ? (
        <p className="flex items-start gap-1.5 text-[11px] text-yellow-600 dark:text-yellow-500">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          <span>{forkPushWarning}</span>
        </p>
      ) : null}
      <div
        className={cn(
          'grid overflow-hidden transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
          canReuseSelectedBranch ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
        )}
        aria-hidden={!canReuseSelectedBranch}
        inert={!canReuseSelectedBranch}
      >
        <div className="min-h-0">
          <div className="pt-3">
            <ComposerBranchChoice
              existingBranchName={reuseEligibleBranch ?? smartNameSelection?.label}
              reuseSelectedBranch={reuseSelectedBranch}
              onReuseSelectedBranchChange={onReuseSelectedBranchChange}
              branchNameOverride={branchNameOverride}
              onBranchNameOverrideChange={onBranchNameOverrideChange}
              onOpenSelectedBranchWorkspace={onOpenSelectedBranchWorkspace}
              disabled={!canReuseSelectedBranch}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
