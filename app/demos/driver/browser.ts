import { existsSync } from 'node:fs'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { sidebarTestIds } from '../../src/renderer/src/Sidebar.testIds.ts'
import { seeds, type SeedName } from '../../src/renderer/src/demo/seeds.ts'
import { installOverlays } from './overlays.ts'
import { colorSchemeFor, mainWindowSize } from './window.ts'

/** The date every demo runs on, so relative times read the same in every recording. */
export const DEMO_DATE = new Date('2026-11-28T09:41:00Z')

/** Thrown when Playwright's Chromium isn't installed. */
export class ChromiumMissingError extends Error {
  constructor() {
    super(
      'Chromium for Playwright is not installed. Run this in app/:\n  npx playwright install chromium'
    )
    this.name = 'ChromiumMissingError'
  }
}

export interface DemoPage {
  browser: Browser
  context: BrowserContext
  page: Page
}

export interface OpenDemoPageOptions {
  /** The demo server's URL. */
  url: string
  seed: SeedName
  /** Where Playwright writes the video; omit for no video. */
  videoDir?: string
}

/**
 * Open the demo app the same way for every recording: Chromium at the main window's size,
 * in the seed's colour scheme, with a frozen clock and the cursor and caption overlays.
 */
export async function openDemoPage({
  url,
  seed,
  videoDir,
}: OpenDemoPageOptions): Promise<DemoPage> {
  if (!existsSync(chromium.executablePath())) throw new ChromiumMissingError()
  const size = mainWindowSize()
  const browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: size,
    colorScheme: colorSchemeFor(seeds[seed]),
    ...(videoDir ? { recordVideo: { dir: videoDir, size } } : {}),
  })
  await context.addInitScript(installOverlays)
  const page = await context.newPage()
  await page.clock.setFixedTime(DEMO_DATE)
  await page.goto(`${url}?seed=${encodeURIComponent(seed)}`)
  await page.getByTestId(sidebarTestIds.settingsButton).waitFor()
  return { browser, context, page }
}
