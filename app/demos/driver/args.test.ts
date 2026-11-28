import { describe, expect, it } from 'vitest'
import { parseRecordArgs } from './args.ts'

describe('demo:record arguments', () => {
  it('takes a scenario name and records it with pacing and video', () => {
    expect(parseRecordArgs(['add-rename-recolour-install'])).toEqual({
      name: 'add-rename-recolour-install',
      fast: false,
      beats: false,
    })
  })

  it('runs fast with --fast, in either position', () => {
    expect(parseRecordArgs(['--fast', 'smoke'])).toEqual({
      name: 'smoke',
      fast: true,
      beats: false,
    })
  })

  it('has no name when none is given, so the command lists the scenarios', () => {
    expect(parseRecordArgs([])).toEqual({ name: null, fast: false, beats: false })
  })

  it('freezes beats with --beats, which also runs fast with no video', () => {
    expect(parseRecordArgs(['smoke', '--beats'])).toEqual({
      name: 'smoke',
      fast: true,
      beats: true,
    })
  })

  it('rejects an unknown flag', () => {
    expect(() => parseRecordArgs(['smoke', '--slow'])).toThrow('Unknown option --slow')
  })
})
