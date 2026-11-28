import type { SeedName } from '../../src/renderer/src/demo/seeds.ts'
import type { Models } from '../models/index.ts'
import type { DemoDriver } from './driver.ts'

/** What a scenario's steps receive: the driver's caption and pause, and the component models. */
export interface ScenarioContext extends Models {
  caption: DemoDriver['caption']
  pause: DemoDriver['pause']
  beat: DemoDriver['beat']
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
