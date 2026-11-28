import { describe, expect, it } from 'vitest'
import { seeds, type Seed } from '../../src/renderer/src/demo/seeds.ts'
import { colorSchemeFor, mainWindowSize } from './window.ts'

describe('the demo window', () => {
  it('matches the main window size in tauri.conf.json', () => {
    expect(mainWindowSize()).toEqual({ width: 1180, height: 760 })
  })

  it('uses the colour scheme the seed’s theme resolves to, with "system" as dark', () => {
    const themed = (theme: Seed['appearance']['theme']): Seed => ({
      ...seeds.empty,
      appearance: { ...seeds.empty.appearance, theme },
    })

    expect(colorSchemeFor(themed('light'))).toBe('light')
    expect(colorSchemeFor(themed('dark'))).toBe('dark')
    expect(colorSchemeFor(themed('system'))).toBe('dark')
  })
})
