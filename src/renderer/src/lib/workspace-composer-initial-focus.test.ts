// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest'
import { getWorkspaceComposerInitialFocusTarget } from './workspace-composer-initial-focus'

function makeRoot(markup: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = markup
  return root
}

describe('getWorkspaceComposerInitialFocusTarget', () => {
  it('prefers the note field when present', () => {
    const root = makeRoot(
      '<input data-workspace-name-input="true" /><textarea data-workspace-note-input="true"></textarea>'
    )
    expect(getWorkspaceComposerInitialFocusTarget(root)).toBe(
      root.querySelector('[data-workspace-note-input="true"]')
    )
  })

  it('falls back to the name input when no note field exists', () => {
    const root = makeRoot('<input data-workspace-name-input="true" />')
    expect(getWorkspaceComposerInitialFocusTarget(root)).toBe(
      root.querySelector('[data-workspace-name-input="true"]')
    )
  })

  it('falls back to source pill then project combobox', () => {
    const root = makeRoot(
      '<div data-project-combobox-root="true" role="combobox"></div><div data-workspace-source-pill="true" tabindex="0"></div>'
    )
    expect(getWorkspaceComposerInitialFocusTarget(root)).toBe(
      root.querySelector('[data-workspace-source-pill="true"]')
    )
  })

  it('returns null when no candidate exists', () => {
    expect(getWorkspaceComposerInitialFocusTarget(makeRoot('<div></div>'))).toBeNull()
  })
})
