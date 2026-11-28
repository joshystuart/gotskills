import { readFile } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import { CHROME_MISSING, findChrome as findChromeIn } from '../../../../app/scripts/findChrome.mjs'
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
 * The Chromium to launch, found the same way as `npm run demo:record` finds it; exits with
 * the install line when there is none.
 * @param {{ executablePath(): string }} chromium
 */
export function findChrome(chromium) {
  const found = findChromeIn(chromium)
  if (!found) {
    console.error(CHROME_MISSING)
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
