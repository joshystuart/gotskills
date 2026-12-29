import { describe, expect, it } from 'vitest'
import { seedFromSearch } from './demoSeed'
import { seeds } from './seeds'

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

describe('the findings in the seeds', () => {
  it('point at the text they quote', () => {
    const skills = Object.values(seeds).flatMap((seed) =>
      seed.remotes.flatMap((remote) =>
        [remote, ...(remote.later ?? [])].flatMap((version) => version.skills)
      )
    )
    const quoted = skills.flatMap((skill) =>
      (skill.findings ?? []).map(({ path, line, excerpt }) => {
        const lines = skill.files.find((file) => file.path === path)?.content.split('\n')
        return { excerpt, found: lines?.[(line ?? 0) - 1] }
      })
    )
    expect(quoted.length).toBeGreaterThan(0)
    for (const { excerpt, found } of quoted) expect(found).toBe(excerpt)
  })
})
