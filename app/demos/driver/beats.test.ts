import { describe, expect, it } from 'vitest'
import { createBeatRecorder } from './beats.ts'

describe('beats', () => {
  it('saves each beat by name when beats are on', async () => {
    const saved: string[] = []
    const beat = createBeatRecorder(async (name) => {
      saved.push(name)
    })

    await beat('added')
    await beat('renamed')

    expect(saved).toEqual(['added', 'renamed'])
  })

  it('does nothing when beats are off, but still checks the names', async () => {
    const beat = createBeatRecorder(null)

    await beat('added')

    await expect(beat('added')).rejects.toThrow('Beat "added" is already in this scenario')
  })

  it('rejects a name that is not kebab-case', async () => {
    const beat = createBeatRecorder(null)

    await expect(beat('Added Registry')).rejects.toThrow(
      'Beat names are kebab-case, like "registry-added", not "Added Registry"'
    )
  })
})
