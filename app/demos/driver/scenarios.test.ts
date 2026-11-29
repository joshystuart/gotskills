import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { listScenarios } from './scenarios.ts'

describe('finding scenarios', () => {
  it('lists each scenario file by name, sorted, skipping tests and folders', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'scenarios-'))
    for (const file of ['zebra.ts', 'add-registry.ts', 'add-registry.test.ts', 'notes.md']) {
      writeFileSync(path.join(dir, file), '')
    }
    mkdirSync(path.join(dir, 'helpers.ts'))

    expect(listScenarios(dir)).toEqual(['add-registry', 'zebra'])
  })
})
