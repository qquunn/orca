import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Repo } from '../shared/repo-types'
import { scheduleAutoPull, selectAutoPullTargets } from './git-auto-pull-scheduler'
import type { Store } from './persistence'
import type { OrcaRuntimeService } from './runtime/orca-runtime'

function makeRepo(overrides: Partial<Repo> = {}): Repo {
  return {
    id: overrides.id ?? 'repo-1',
    path: overrides.path ?? '/tmp/repo-1',
    displayName: overrides.displayName ?? 'repo-1',
    badgeColor: '#000000',
    addedAt: 0,
    ...overrides
  }
}

function makeStore(repos: Repo[]): Pick<Store, 'getRepos'> {
  return { getRepos: () => repos }
}

describe('selectAutoPullTargets', () => {
  it('lists only repos with a non-off interval', () => {
    const store = makeStore([
      makeRepo({ id: 'r1', autoPullInterval: '5m' }),
      makeRepo({ id: 'r2', autoPullInterval: 'off' }),
      makeRepo({ id: 'r3' }),
      makeRepo({ id: 'r4', kind: 'folder', autoPullInterval: '1m' })
    ])
    expect(selectAutoPullTargets(store as Store)).toEqual([{ repoId: 'r1', intervalMinutes: 5 }])
  })
})

describe('scheduleAutoPull', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('pulls due repos on the tick and advances their next-due time', async () => {
    const repo = makeRepo({ id: 'r1', path: '/tmp/r1', autoPullInterval: '1m' })
    const store = makeStore([repo])
    const runtime = {
      fetchRuntimeGit: vi.fn().mockResolvedValue({ ok: true }),
      fastForwardRuntimeGit: vi.fn().mockResolvedValue({ ok: true })
    } as unknown as OrcaRuntimeService

    const stop = scheduleAutoPull({ store: store as Store, runtime, tickMs: 60_000 })
    await vi.advanceTimersByTimeAsync(60_000)

    expect(runtime.fetchRuntimeGit).toHaveBeenCalledTimes(1)
    expect(runtime.fastForwardRuntimeGit).toHaveBeenCalledTimes(1)

    // Not due again until the next minute.
    await vi.advanceTimersByTimeAsync(30_000)
    expect(runtime.fetchRuntimeGit).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(30_000)
    expect(runtime.fetchRuntimeGit).toHaveBeenCalledTimes(2)
    stop()
  })

  it('skips repos whose interval is off', async () => {
    const repo = makeRepo({ id: 'r1', path: '/tmp/r1', autoPullInterval: 'off' })
    const store = makeStore([repo])
    const runtime = {
      fetchRuntimeGit: vi.fn().mockResolvedValue({ ok: true }),
      fastForwardRuntimeGit: vi.fn().mockResolvedValue({ ok: true })
    } as unknown as OrcaRuntimeService

    const stop = scheduleAutoPull({ store: store as Store, runtime, tickMs: 60_000 })
    await vi.advanceTimersByTimeAsync(60_000)

    expect(runtime.fetchRuntimeGit).not.toHaveBeenCalled()
    expect(runtime.fastForwardRuntimeGit).not.toHaveBeenCalled()
    stop()
  })
})
