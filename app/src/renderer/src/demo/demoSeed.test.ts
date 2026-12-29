import { describe, expect, it } from 'vitest'
import { seedFromSearch } from './demoSeed'

describe('choosing the demo seed from the URL', () => {
  it('uses the seed named in ?seed=', () => {
    expect(seedFromSearch('?seed=empty')).toBe('empty')
  })

  it('defaults to the empty seed', () => {
    expect(seedFromSearch('')).toBe('empty')
  })

  it('rejects an unknown seed and names the known ones', () => {
    expect(() => seedFromSearch('?seed=crowded')).toThrow(
      'Unknown demo seed "crowded". Seeds: empty, flagged'
    )
  })
})
