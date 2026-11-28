import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

/**
 * The Chromium to launch for demos and launch videos: `CHROME`, else Playwright's pinned build,
 * else the newest one in the Playwright cache, since any cached Chromium renders the same CSS.
 * Returns null when there is none.
 * @param {{ executablePath(): string }} chromium Playwright's `chromium`
 * @returns {string | null}
 */
export function findChrome(chromium) {
  if (process.env.CHROME) return process.env.CHROME
  const pinned = chromium.executablePath()
  if (existsSync(pinned)) return pinned
  const caches = ['.cache/ms-playwright', 'Library/Caches/ms-playwright']
    .map((dir) => path.join(homedir(), dir))
    .filter((dir) => existsSync(dir))
  const builds = caches
    .flatMap((cache) =>
      readdirSync(cache)
        .filter((dir) => /^chromium-\d+$/.test(dir))
        .map((dir) => ({ cache, dir, revision: Number(dir.split('-')[1]) }))
    )
    .sort((a, b) => b.revision - a.revision)
  return (
    builds
      .flatMap(({ cache, dir }) => [
        path.join(cache, dir, 'chrome-linux64/chrome'),
        path.join(cache, dir, 'chrome-linux/chrome'),
        path.join(cache, dir, 'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium'),
        path.join(cache, dir, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'),
      ])
      .find((file) => existsSync(file)) ?? null
  )
}

/** What to tell someone with no Chromium. */
export const CHROME_MISSING =
  'No Chromium found. Run `npx playwright install chromium` in app/, or set CHROME=/path/to/chrome.'
