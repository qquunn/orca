import type { AutoPullInterval } from '../../../../../../shared/git-auto-pull'
import { AUTO_PULL_INTERVALS } from '../../../../../../shared/git-auto-pull'
import type { Repo } from '../../../../../../shared/repo-types'
import { SearchableSetting } from '../../SearchableSetting'
import { SettingsSegmentedControl } from '../../SettingsFormControls'
import { translate } from '@/i18n/i18n'
import { searchKeywords } from '../../settings-search-keywords'

type RepositoryAutoPullSectionProps = {
  repo: Repo
  updateRepo: (repoId: string, updates: Pick<Repo, 'autoPullInterval'>) => void
  forceVisible?: boolean
}

const INTERVAL_LABELS: Record<AutoPullInterval, () => string> = {
  off: () => translate('auto.components.settings.RepositoryAutoPullSection.off', 'Off'),
  '1m': () => translate('auto.components.settings.RepositoryAutoPullSection.1m', '1 min'),
  '5m': () => translate('auto.components.settings.RepositoryAutoPullSection.5m', '5 min'),
  '10m': () => translate('auto.components.settings.RepositoryAutoPullSection.10m', '10 min'),
  '60m': () => translate('auto.components.settings.RepositoryAutoPullSection.60m', '60 min')
}

export function RepositoryAutoPullSection({
  repo,
  updateRepo,
  forceVisible
}: RepositoryAutoPullSectionProps): React.JSX.Element {
  const interval = repo.autoPullInterval ?? 'off'

  const updateInterval = (next: AutoPullInterval) => {
    if (next === interval) {
      return
    }
    updateRepo(repo.id, { autoPullInterval: next })
  }

  return (
    <SearchableSetting
      title={translate(
        'auto.components.settings.RepositoryAutoPullSection.title',
        'Auto-Pull'
      )}
      description={translate(
        'auto.components.settings.RepositoryAutoPullSection.description',
        'Keep this project’s default branch up to date in the background.'
      )}
      keywords={searchKeywords([
        repo.displayName,
        { key: 'auto.components.settings.repository.search.autoPull', fallback: 'auto pull' },
        { key: 'auto.components.settings.repository.search.pull', fallback: 'pull' },
        { key: 'auto.components.settings.repository.search.fetch', fallback: 'fetch' }
      ])}
      className="space-y-3"
      forceVisible={forceVisible}
    >
      <div className="space-y-1">
        <div className="text-sm font-semibold">
          {translate(
            'auto.components.settings.RepositoryAutoPullSection.title',
            'Auto-Pull'
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {translate(
            'auto.components.settings.RepositoryAutoPullSection.longDescription',
            'Orca fetches and fast-forwards the default branch at the chosen interval. Local-only commits are never overwritten; conflicts are left for you to resolve.'
          )}
        </p>
      </div>
      <SettingsSegmentedControl<AutoPullInterval>
        value={interval}
        onChange={updateInterval}
        ariaLabel={translate(
          'auto.components.settings.RepositoryAutoPullSection.intervalLabel',
          'Auto-pull interval'
        )}
        size="sm"
        options={AUTO_PULL_INTERVALS.map((value) => ({
          value,
          label: INTERVAL_LABELS[value]()
        }))}
      />
    </SearchableSetting>
  )
}
