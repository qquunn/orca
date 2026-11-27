/** How often Orca auto-pulls a repository's default branch while the app runs. */
export type AutoPullInterval = 'off' | '1m' | '5m' | '10m' | '60m'

export const AUTO_PULL_INTERVALS: readonly AutoPullInterval[] = [
  'off',
  '1m',
  '5m',
  '10m',
  '60m'
]

export const AUTO_PULL_INTERVAL_MINUTES: Record<AutoPullInterval, number | null> = {
  off: null,
  '1m': 1,
  '5m': 5,
  '10m': 10,
  '60m': 60
}

export function sanitizeAutoPullInterval(value: unknown): AutoPullInterval | undefined {
  return typeof value === 'string' && (AUTO_PULL_INTERVALS as readonly string[]).includes(value)
    ? (value as AutoPullInterval)
    : undefined
}
