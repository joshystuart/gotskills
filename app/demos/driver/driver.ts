import type { Locator, Page } from 'playwright'
import type { RecordMode } from './args.ts'
import { createBeatRecorder, type SaveBeat } from './beats.ts'
import { easedPath, type Point } from './motion.ts'

/** How a driver paces its actions for a viewer. */
export interface Pacing {
  /** How long the cursor takes to reach a target. */
  moveMs: number
  /** Delay between typed characters. */
  typeDelayMs: number
  /** How long the driver holds after each action, once the UI has settled. */
  beatMs: number
  /** How long a new caption holds before the next step. */
  captionMs: number
  /** Whether `pause` waits at all. */
  pauses: boolean
}

/** Pacing for a recording a viewer can follow. */
const PACED: Pacing = {
  moveMs: 650,
  typeDelayMs: 70,
  beatMs: 450,
  captionMs: 1400,
  pauses: true,
}

/** No pacing at all, to check that a scenario still works. */
const FAST: Pacing = { moveMs: 0, typeDelayMs: 0, beatMs: 0, captionMs: 0, pauses: false }

/**
 * Freezing beats: no cursor travel or typing delay, but the scenario's pauses still run, so a
 * beat taken after a pause shows the UI after it has caught up.
 */
const BEATS: Pacing = { ...FAST, pauses: true }

/** The pacing for each way of running a scenario. */
export const PACING: Record<RecordMode, Pacing> = { paced: PACED, fast: FAST, beats: BEATS }

const FRAME_MS = 16

/** Height at the bottom of the window that the caption bar can cover. */
const CAPTION_CLEARANCE = 110

/**
 * Performs a scenario's visible actions. Each one takes a test ID, moves the overlaid cursor
 * to the element, acts, and returns once the UI has settled.
 */
export interface DemoDriver {
  click(testId: string): Promise<void>
  rightClick(testId: string): Promise<void>
  /** Click into a field, select what it holds, and type over it. */
  type(testId: string, text: string): Promise<void>
  press(testId: string, key: string): Promise<void>
  hover(testId: string): Promise<void>
  waitFor(testId: string): Promise<void>
  waitForHidden(testId: string): Promise<void>
  caption(text: string): Promise<void>
  pause(ms: number): Promise<void>
  /** Freeze the page as a launch-video beat; does nothing unless beats are on. */
  beat(name: string): Promise<void>
}

/** A driver for `page`, paced by `pacing`, that saves beats with `saveBeat` when given one. */
export function createDriver(
  page: Page,
  pacing: Pacing,
  saveBeat: SaveBeat | null = null
): DemoDriver {
  const beat = createBeatRecorder(saveBeat)
  const viewport = page.viewportSize() ?? { width: 1180, height: 760 }
  let cursor: Point = { x: viewport.width / 2, y: viewport.height / 2 }

  async function wait(ms: number): Promise<void> {
    if (ms > 0) await page.waitForTimeout(ms)
  }

  async function settle(): Promise<void> {
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
    )
    await wait(pacing.beatMs)
  }

  async function visible(testId: string): Promise<Locator> {
    const target = page.getByTestId(testId)
    await target.waitFor({ state: 'visible' })
    await target.evaluate((el, clearBelow) => {
      const box = el.getBoundingClientRect()
      if (box.top < 60 || box.bottom > window.innerHeight - clearBelow) {
        el.scrollIntoView({ block: 'center', behavior: 'instant' })
      }
    }, CAPTION_CLEARANCE)
    return target
  }

  async function moveTo(testId: string): Promise<void> {
    const box = await (await visible(testId)).boundingBox()
    if (!box) throw new Error(`${testId} has no box to move to`)
    const target = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    for (const point of easedPath(cursor, target, pacing.moveMs / FRAME_MS)) {
      await page.mouse.move(point.x, point.y)
      await wait(pacing.moveMs > 0 ? FRAME_MS : 0)
    }
    cursor = target
  }

  async function press(button: 'left' | 'right'): Promise<void> {
    await page.mouse.down({ button })
    await wait(pacing.moveMs > 0 ? 70 : 0)
    await page.mouse.up({ button })
  }

  return {
    async click(testId) {
      await moveTo(testId)
      await press('left')
      await settle()
    },
    async rightClick(testId) {
      await moveTo(testId)
      await press('right')
      await settle()
    },
    async type(testId, text) {
      await moveTo(testId)
      await press('left')
      await page.keyboard.press('ControlOrMeta+A')
      await page.keyboard.type(text, { delay: pacing.typeDelayMs })
      await settle()
    },
    async press(testId, key) {
      await (await visible(testId)).press(key)
      await settle()
    },
    async hover(testId) {
      await moveTo(testId)
      await settle()
    },
    async waitFor(testId) {
      await visible(testId)
    },
    async waitForHidden(testId) {
      await page.getByTestId(testId).waitFor({ state: 'hidden' })
    },
    async caption(text) {
      await page.evaluate((caption) => window.__demoOverlay?.setCaption(caption), text)
      await wait(pacing.captionMs)
    },
    async pause(ms) {
      if (pacing.pauses) await wait(ms)
    },
    beat,
  }
}
