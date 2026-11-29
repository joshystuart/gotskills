/**
 * How `npm run demo:record` runs a scenario: `paced` records a video a viewer can follow,
 * `fast` checks that the scenario still works, and `beats` freezes its launch-video beats.
 */
export type RecordMode = 'paced' | 'fast' | 'beats'

/** What `npm run demo:record` was asked to do. */
export interface RecordArgs {
  /** The scenario to run, or null to list the scenarios. */
  name: string | null
  mode: RecordMode
}

const MODE_FLAGS: Record<string, RecordMode> = { '--fast': 'fast', '--beats': 'beats' }

/** Parse the command-line arguments of `npm run demo:record`. */
export function parseRecordArgs(argv: string[]): RecordArgs {
  const args: RecordArgs = { name: null, mode: 'paced' }
  for (const arg of argv) {
    const mode = MODE_FLAGS[arg]
    if (mode) {
      if (args.mode !== 'paced') throw new Error('Choose one of --fast and --beats')
      args.mode = mode
    } else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`)
    else if (args.name === null) args.name = arg
    else throw new Error(`Give one scenario name, not ${args.name} and ${arg}`)
  }
  return args
}
