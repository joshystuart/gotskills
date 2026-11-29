import { seeds, type SeedName } from './seeds'

function isSeedName(name: string): name is SeedName {
  return Object.hasOwn(seeds, name)
}

/** The seed a demo URL asks for with `?seed=<name>`, or `empty` when it names none. */
export function seedFromSearch(search: string): SeedName {
  const name = new URLSearchParams(search).get('seed') ?? 'empty'
  if (isSeedName(name)) return name
  throw new Error(`Unknown demo seed "${name}". Seeds: ${Object.keys(seeds).join(', ')}`)
}
