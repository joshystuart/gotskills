import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { findChrome, loadChromium, serveDirectory } from './chrome.mjs'

const args = process.argv.slice(2)

/** @param {string} name */
function flag(name) {
  const i = args.indexOf(name)
  if (i === -1) return undefined
  const [, value] = args.splice(i, 2)
  return value
}

const at = flag('--at')
const fps = Number(flag('--fps') ?? 30)
const [html, outDir] = args
if (!html || !outDir) {
  console.error('usage: capture.mjs <story.html> <outDir> [--at <seconds,...>] [--fps 30]')
  process.exit(2)
}

/**
 * Pause every animation in the story and in its beat iframes at `ms`. Runs in the page.
 * @param {number} ms
 */
const seek = (ms) => {
  const docs = [
    document,
    ...[...document.querySelectorAll('iframe')].map((f) => f.contentDocument).filter(Boolean),
  ]
  for (const doc of docs) {
    for (const animation of doc.getAnimations()) {
      animation.pause()
      animation.currentTime = ms
    }
  }
}

const chromium = loadChromium()
const server = await serveDirectory(path.dirname(path.resolve(html)))
if (!at) rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch({
  executablePath: findChrome(chromium),
  args: ['--no-sandbox'],
})
try {
  const page = await browser.newPage({
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 1.2,
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('requestfailed', (request) => errors.push(`failed to load ${request.url()}`))
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`)
  })
  await page.goto(new URL(path.basename(html), server.url).href)
  await page.evaluate(async () => {
    await window.Kit?.ready
    await document.fonts.ready
    window.setup?.()
  })
  await page.evaluate(
    ([seekSource]) => {
      window.__seek = new Function(`return ${seekSource}`)()
      window.__seek((window.layoutTime ?? 15) * 1000)
      window.placeCursor?.()
    },
    [seek.toString()]
  )
  if (errors.length) throw new Error(`story page errors:\n${errors.join('\n')}`)
  const total = await page.evaluate(() => window.totalDuration)
  if (!total) throw new Error('story must set window.totalDuration (Kit.timeline does this)')

  const indices = at
    ? at.split(',').map((s) => Math.min(Math.round(Number(s) * fps), Math.round(total * fps) - 1))
    : [...Array(Math.round(total * fps)).keys()]
  for (const i of indices) {
    await page.evaluate((t) => window.__seek((window.warp ? window.warp(t) : t) * 1000), i / fps)
    const name = at
      ? `t${(i / fps).toFixed(2).padStart(6, '0')}.png`
      : `f${String(i).padStart(4, '0')}.png`
    await page.screenshot({ path: path.join(outDir, name) })
  }
  console.log(`${indices.length} frame(s) -> ${outDir} (video length ${total.toFixed(1)}s)`)
} finally {
  await browser.close()
  server.close()
}
