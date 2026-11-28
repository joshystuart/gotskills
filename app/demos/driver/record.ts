import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import path from 'node:path'
import { startDemoServer } from '../../scripts/demoServer.mjs'
import { createModels } from '../models/index.ts'
import { parseRecordArgs, type RecordArgs } from './args.ts'
import { openDemoPage } from './browser.ts'
import { BEATS, createDriver, FAST, PACED } from './driver.ts'
import { listScenarios, loadScenario } from './scenarios.ts'
import { beatSaver } from './snapshot.ts'

const OUTPUT_DIR = path.resolve(import.meta.dirname, '../../.demo-output')
const END_HOLD_MS = 1000

async function record({ name, fast, beats }: RecordArgs & { name: string }): Promise<void> {
  const definition = await loadScenario(name)
  mkdirSync(OUTPUT_DIR, { recursive: true })
  const beatsDir = path.join(OUTPUT_DIR, name)
  if (beats) rmSync(beatsDir, { recursive: true, force: true })
  const videoDir = fast ? undefined : mkdtempSync(path.join(OUTPUT_DIR, 'video-'))
  const server = await startDemoServer()
  try {
    const { browser, context, page } = await openDemoPage({
      url: server.url,
      seed: definition.seed,
      videoDir,
    })
    const started = Date.now()
    try {
      const demo = createDriver(
        page,
        beats ? BEATS : fast ? FAST : PACED,
        beats ? beatSaver(page, beatsDir) : null
      )
      await definition.steps({
        ...createModels(demo),
        caption: demo.caption,
        pause: demo.pause,
        beat: demo.beat,
        demo,
      })
      await demo.pause(END_HOLD_MS)
    } catch (error) {
      const shot = path.join(OUTPUT_DIR, `${name}-failure.png`)
      await page.screenshot({ path: shot })
      console.error(`Failed; the page at that moment is in ${shot}`)
      throw error
    } finally {
      const video = page.video()
      await context.close()
      if (video && !fast) {
        const file = path.join(OUTPUT_DIR, `${name}.webm`)
        await video.saveAs(file)
        console.log(`Recorded ${file}`)
      }
      await browser.close()
    }
    console.log(`${name} ran in ${((Date.now() - started) / 1000).toFixed(1)}s`)
    if (beats) console.log(`Beats in ${path.join(beatsDir, 'beats')}`)
  } finally {
    await server.close()
    if (videoDir) rmSync(videoDir, { recursive: true, force: true })
  }
}

try {
  const args = parseRecordArgs(process.argv.slice(2))
  if (args.name === null) {
    console.log('Usage: npm run demo:record <scenario> [--fast | --beats]\n\nScenarios:')
    for (const name of listScenarios()) console.log(`  ${name}`)
  } else {
    await record({ ...args, name: args.name })
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
