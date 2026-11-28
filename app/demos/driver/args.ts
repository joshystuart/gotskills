/** What `npm run demo:record` was asked to do. */
export interface RecordArgs {
  /** The scenario to run, or null to list the scenarios. */
  name: string | null
  /** Run with no pacing and no video, to check that a scenario still works. */
  fast: boolean
}

/** Parse the command-line arguments of `npm run demo:record`. */
export function parseRecordArgs(argv: string[]): RecordArgs {
  const args: RecordArgs = { name: null, fast: false }
  for (const arg of argv) {
    if (arg === '--fast') args.fast = true
    else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`)
    else if (args.name === null) args.name = arg
    else throw new Error(`Give one scenario name, not ${args.name} and ${arg}`)
  }
  return args
}
