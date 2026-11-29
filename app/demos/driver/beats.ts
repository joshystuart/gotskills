const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Freezes the page as the named beat. */
export type SaveBeat = (name: string) => Promise<void>

/**
 * A scenario's `beat(name)`: it checks that names are kebab-case and unique within the
 * scenario, and saves a beat only when `save` is given (`demo:record --beats`).
 */
export function createBeatRecorder(save: SaveBeat | null): (name: string) => Promise<void> {
  const seen = new Set<string>()
  return async (name) => {
    if (!KEBAB_CASE.test(name)) {
      throw new Error(`Beat names are kebab-case, like "registry-added", not "${name}"`)
    }
    if (seen.has(name)) throw new Error(`Beat "${name}" is already in this scenario`)
    seen.add(name)
    if (save) await save(name)
  }
}
