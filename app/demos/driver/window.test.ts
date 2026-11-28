import { describe, expect, it } from 'vitest'
import { mainWindowSize } from './window.ts'

describe('the demo window', () => {
  it('matches the main window size in tauri.conf.json', () => {
    expect(mainWindowSize()).toEqual({ width: 1180, height: 760 })
  })
})
