import { existsSync, readFile, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import path from 'node:path'
import { REPO_ROOT } from './workdir.mjs'

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
}

/** Playwright's Chromium, loaded from `app/node_modules`. */
export function loadChromium() {
  const require = createRequire(path.join(REPO_ROOT, 'app/package.json'))
  try {
    return require('playwright').chromium
  } catch {
    console.error('Playwright is not installed. Run `npm ci` in app/ first.')
    process.exit(1)
  }
}

/**
 * The Chromium to launch: `CHROME`, else Playwright's pinned build, else the newest one in the
 * Playwright cache, since any cached Chromium renders the same CSS.
 * @param {{ executablePath(): string }} chromium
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
  const found = builds
    .flatMap(({ cache, dir }) => [
      path.join(cache, dir, 'chrome-linux64/chrome'),
      path.join(cache, dir, 'chrome-linux/chrome'),
      path.join(cache, dir, 'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium'),
      path.join(cache, dir, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'),
    ])
    .find((file) => existsSync(file))
  if (!found) {
    console.error(
      'No Chromium found. Run `npx playwright install chromium` in app/, or set CHROME=/path/to/chrome.'
    )
    process.exit(1)
  }
  return found
}

/**
 * Serve `root` over HTTP on a free local port, so a story can reach into its beat iframes.
 * @param {string} root
 * @returns {Promise<{ url: string, close: () => void }>}
 */
export async function serveDirectory(root) {
  const server = createServer((req, res) => {
    const file = path.join(root, decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname))
    if (!file.startsWith(root)) return void res.writeHead(403).end()
    readFile(file, (error, body) => {
      if (error) return void res.writeHead(404).end()
      res
        .writeHead(200, {
          'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        })
        .end(body)
    })
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() }
}
