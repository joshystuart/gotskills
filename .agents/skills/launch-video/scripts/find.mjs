import { readFileSync } from 'node:fs'
import path from 'node:path'
import { findChrome, loadChromium, serveDirectory } from './chrome.mjs'

const [file, text] = process.argv.slice(2)
if (!file || !text) {
  console.error('usage: find.mjs <beats/name.html> <text>')
  process.exit(2)
}

/**
 * Runs in the beat: a selector, box and text for the smallest elements containing `needle`
 * and for their clickable or labelled ancestors. Selectors prefer `data-testid`, then other
 * `data-*` attributes, then `aria-label`.
 * @param {string} needle
 */
function locate(needle) {
  const describe = (el) => {
    const parts = []
    for (
      let node = el;
      node && node !== document.body && parts.length < 4;
      node = node.parentElement
    ) {
      const attributes = [...node.attributes]
      const testId = attributes.find((a) => a.name === 'data-testid')
      const data =
        testId ??
        attributes.find((a) => a.name.startsWith('data-') && !/^data-(state|kit)/.test(a.name))
      const label = node.getAttribute('aria-label')
      const part =
        node.tagName.toLowerCase() +
        (node.id ? `#${CSS.escape(node.id)}` : '') +
        (data ? `[${data.name}${data.value ? `="${data.value.slice(0, 80)}"` : ''}]` : '') +
        (label && !testId ? `[aria-label="${label.slice(0, 50)}"]` : '')
      parts.unshift(part)
      if (data || label || node.id) {
        const selector = parts.join(' > ')
        try {
          if (document.querySelectorAll(selector).length === 1) return selector
        } catch {
          continue
        }
      }
    }
    return parts.join(' > ')
  }
  const matches = [...document.querySelectorAll('body *')].filter(
    (el) =>
      el.textContent.includes(needle) &&
      ![...el.children].some((c) => c.textContent.includes(needle))
  )
  return matches.slice(0, 6).map((el) => {
    const chain = []
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      if (
        node === el ||
        node.matches(
          'button, a, input, [role], [aria-label], [data-testid], li, section, aside, form'
        )
      ) {
        const r = node.getBoundingClientRect()
        chain.push(
          `${describe(node)}  @ ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}  "${node.textContent.trim().slice(0, 50)}"`
        )
      }
      if (chain.length >= 5) break
    }
    return chain.join('\n    ↑ ')
  })
}

const chromium = loadChromium()
const server = await serveDirectory(path.dirname(path.resolve(file)))
const browser = await chromium.launch({
  executablePath: findChrome(chromium),
  args: ['--no-sandbox'],
})
try {
  const [width, height] = (
    /name="kit-viewport" content="(\d+)x(\d+)"/.exec(readFileSync(file, 'utf8')) ?? [0, 1180, 760]
  )
    .slice(1)
    .map(Number)
  const page = await browser.newPage({ viewport: { width, height } })
  await page.goto(new URL(path.basename(file), server.url).href)
  const found = await page.evaluate(locate, text)
  console.log(found.length ? found.join('\n\n') : `no element contains "${text}"`)
} finally {
  await browser.close()
  server.close()
}
