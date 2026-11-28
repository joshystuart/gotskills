import type { SeedName } from '../../src/renderer/src/demo/seeds.ts'
import type { DemoDriver } from './driver.ts'

/** What a scenario's steps receive. */
export interface ScenarioContext {
  caption: DemoDriver['caption']
  pause: DemoDriver['pause']
  demo: DemoDriver
}

/** A recorded walkthrough: the seed it starts from and the steps it takes. */
export interface Scenario {
  seed: SeedName
  steps: (context: ScenarioContext) => Promise<void>
}

/** Define a scenario. A scenario file's default export is one of these. */
export function scenario(definition: Scenario): Scenario {
  return definition
}
