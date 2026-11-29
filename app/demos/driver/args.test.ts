import { describe, expect, it } from 'vitest'
import { parseRecordArgs } from './args.ts'

describe('demo:record arguments', () => {
  it('takes a scenario name and records it with pacing and video', () => {
    expect(parseRecordArgs(['add-rename-recolour-install'])).toEqual({
      name: 'add-rename-recolour-install',
      mode: 'paced',
    })
  })

  it('runs fast with --fast, in either position', () => {
    expect(parseRecordArgs(['--fast', 'smoke'])).toEqual({ name: 'smoke', mode: 'fast' })
  })

  it('freezes beats with --beats', () => {
    expect(parseRecordArgs(['smoke', '--beats'])).toEqual({ name: 'smoke', mode: 'beats' })
  })

  it('takes one mode at a time', () => {
    expect(() => parseRecordArgs(['smoke', '--fast', '--beats'])).toThrow(
      'Choose one of --fast and --beats'
    )
  })

  it('has no name when none is given, so the command lists the scenarios', () => {
    expect(parseRecordArgs([])).toEqual({ name: null, mode: 'paced' })
  })

  it('rejects an unknown flag', () => {
    expect(() => parseRecordArgs(['smoke', '--slow'])).toThrow('Unknown option --slow')
  })
})
