import { readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Scenario } from './scenario.ts'

/** Where scenario files live; a file's name is its scenario's name. */
export const SCENARIOS_DIR = path.resolve(import.meta.dirname, '../scenarios')

/** The names of the scenarios in `dir`, sorted. */
export function listScenarios(dir: string = SCENARIOS_DIR): string[] {
  return readdirSync(dir)
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    .filter((file) => statSync(path.join(dir, file)).isFile())
    .map((file) => file.slice(0, -'.ts'.length))
    .sort()
}

/** Import the scenario named `name`, or throw naming the scenarios there are. */
export async function loadScenario(name: string, dir: string = SCENARIOS_DIR): Promise<Scenario> {
  const names = listScenarios(dir)
  if (!names.includes(name)) {
    throw new Error(`No scenario named ${name}. Scenarios: ${names.join(', ') || 'none'}`)
  }
  const module: { default: Scenario } = await import(
    pathToFileURL(path.join(dir, `${name}.ts`)).href
  )
  return module.default
}
