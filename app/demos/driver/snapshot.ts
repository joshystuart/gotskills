import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from 'playwright'
import type { SaveBeat } from './beats.ts'

interface Frozen {
  html: string
  assets: Record<string, string>
  viewport: { width: number; height: number }
}

/**
 * Runs in the page: returns the document frozen into static HTML, with every stylesheet
 * inlined and its colour scheme pinned to the one the page shows now, and the fonts and images it references as base64, skipping the `known` ones.
 * Playwright serialises this function, so it must not use anything from outside it.
 * Ported from T3 Code's launch-video `snapshot.mjs` (MIT, Copyright (c) 2026 T3 Tools Inc.).
 */
async function freeze(known: string[]): Promise<Frozen> {
  const hash = (text: string): string => {
    let h1 = 0xdeadbeef
    let h2 = 0x41c6ce57
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i)
      h1 = Math.imul(h1 ^ c, 2654435761)
      h2 = Math.imul(h2 ^ c, 1597334677)
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
  }
  const assets: Record<string, string> = {}
  const local = (raw: string, base: string): string => {
    if (!raw || raw.startsWith('data:') || raw.startsWith('#')) return raw
    const url = new URL(raw, base).href
    const ext = (new URL(url).pathname.match(/\.[a-z0-9]{1,5}$/i) ?? [''])[0]
    const name = `assets/${hash(url)}${ext}`
    assets[name] = url
    return name
  }
  const urlPattern = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g
  const rewrite = (css: string, base: string): string =>
    css.replace(urlPattern, (_match, _quote, found: string) => `url("${local(found, base)}")`)
  const pinScheme = (rule: CSSRule): string => {
    if (!(rule instanceof CSSMediaRule) || !rule.conditionText.includes('prefers-color-scheme')) {
      return rule.cssText
    }
    if (!matchMedia(rule.conditionText).matches) return ''
    return [...rule.cssRules].map(pinScheme).join('\n')
  }
  const rulesOf = (sheet: CSSStyleSheet): string => {
    try {
      return [...sheet.cssRules].map(pinScheme).join('\n')
    } catch {
      return ''
    }
  }

  let css = ''
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
    css += rewrite(rulesOf(sheet), sheet.href ?? location.href) + '\n'
  }

  const source = [...document.documentElement.querySelectorAll('*')]
  const clone = document.documentElement.cloneNode(true) as HTMLElement
  const copies = [...clone.querySelectorAll('*')]
  source.forEach((el, i) => {
    const copy = copies[i]
    if (el.scrollTop || el.scrollLeft) {
      copy.setAttribute('data-kit-scroll', `${el.scrollLeft},${el.scrollTop}`)
    }
    if (el instanceof HTMLTextAreaElement) copy.textContent = el.value
    else if (el instanceof HTMLInputElement) {
      if (el.type === 'hidden' || el.getAttribute('aria-hidden') === 'true') {
        copy.removeAttribute('value')
        return
      }
      copy.setAttribute('value', el.value)
      if (el.checked) copy.setAttribute('checked', '')
    } else if (el instanceof HTMLImageElement) {
      copy.removeAttribute('srcset')
      copy.setAttribute('src', local(el.currentSrc || el.src, location.href))
    } else if (el instanceof HTMLCanvasElement) {
      const img = document.createElement('img')
      for (const attribute of el.attributes) img.setAttribute(attribute.name, attribute.value)
      try {
        img.src = el.toDataURL()
      } catch {
        img.removeAttribute('src')
      }
      img.style.width = `${el.clientWidth}px`
      img.style.height = `${el.clientHeight}px`
      copy.replaceWith(img)
    } else if (el instanceof HTMLIFrameElement) {
      const box = document.createElement('div')
      for (const attribute of el.attributes) {
        if (attribute.name !== 'src' && attribute.name !== 'srcdoc') {
          box.setAttribute(attribute.name, attribute.value)
        }
      }
      box.setAttribute('data-kit-iframe', el.src)
      copy.replaceWith(box)
    }
    const style = copy.getAttribute('style')
    if (style?.includes('url(')) copy.setAttribute('style', rewrite(style, location.href))
  })
  for (const el of clone.querySelectorAll(
    'script, noscript, style, link, base, [data-demo-overlay]'
  )) {
    el.remove()
  }

  const rootsIn = (root: ParentNode): ShadowRoot[] =>
    [...root.querySelectorAll('*')]
      .map((el) => el.shadowRoot)
      .filter((shadow): shadow is ShadowRoot => shadow !== null)
      .flatMap((shadow) => [shadow, ...rootsIn(shadow)])
  const shadowHtml = (root: ShadowRoot): string => {
    const nested = rootsIn(root)
    const added = [root, ...nested].map((shadow) => {
      const style = document.createElement('style')
      style.textContent = rewrite(
        shadow.adoptedStyleSheets.map((sheet) => rulesOf(sheet)).join('\n'),
        location.href
      )
      shadow.append(style)
      return style
    })
    let inner: string
    try {
      inner = root.getHTML({ serializableShadowRoots: true, shadowRoots: nested })
    } finally {
      for (const style of added) style.remove()
    }
    inner = inner.replace(
      /(<img\b[^>]*?\ssrc=")([^"]+)"/g,
      (_match, head: string, url: string) =>
        `${head}${local(url.replaceAll('&amp;', '&'), location.href)}"`
    )
    return `<template shadowrootmode="open">${rewrite(inner, location.href)}</template>`
  }
  source.forEach((el, i) => {
    if (el.shadowRoot) copies[i].insertAdjacentHTML('afterbegin', shadowHtml(el.shadowRoot))
  })

  const head = clone.querySelector('head')
  const styleEl = document.createElement('style')
  styleEl.textContent = css
  head?.append(styleEl)
  const scheme = document.createElement('meta')
  scheme.name = 'color-scheme'
  scheme.content = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  head?.append(scheme)
  const viewport = document.createElement('meta')
  viewport.name = 'kit-viewport'
  viewport.content = `${innerWidth}x${innerHeight}`
  head?.append(viewport)
  const restore = document.createElement('script')
  restore.textContent =
    'for (const el of document.querySelectorAll("[data-kit-scroll]")) { const [x, y] = el.dataset.kitScroll.split(",").map(Number); el.scrollLeft = x; el.scrollTop = y; }'
  clone.querySelector('body')?.append(restore)

  const fetched: Record<string, string> = {}
  for (const [name, url] of Object.entries(assets)) {
    if (known.includes(name)) continue
    try {
      const buffer = new Uint8Array(await (await fetch(url)).arrayBuffer())
      let binary = ''
      for (let i = 0; i < buffer.length; i += 0x8000) {
        binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000))
      }
      fetched[name] = btoa(binary)
    } catch {
      continue
    }
  }
  return {
    html: `<!doctype html>\n${clone.outerHTML}`,
    assets: fetched,
    viewport: { width: innerWidth, height: innerHeight },
  }
}

/**
 * Freeze `page` into `<dir>/beats/<name>.html`. Fonts and images go to `<dir>/beats/assets`,
 * shared by every beat. Returns the viewport the beat was frozen at.
 */
export async function saveBeat(
  page: Page,
  dir: string,
  name: string
): Promise<{ width: number; height: number }> {
  const beats = path.join(dir, 'beats')
  mkdirSync(path.join(beats, 'assets'), { recursive: true })
  const known = readdirSync(path.join(beats, 'assets')).map((file) => `assets/${file}`)
  const result = await page.evaluate(freeze, known)
  for (const [file, base64] of Object.entries(result.assets)) {
    writeFileSync(path.join(beats, file), Buffer.from(base64, 'base64'))
  }
  writeFileSync(path.join(beats, `${name}.html`), result.html)
  return result.viewport
}

/**
 * Save beats of `page` under `dir` the way a launch video needs them: without the driver's
 * cursor and caption, with the pointer parked outside the app so no hover state is frozen in,
 * and with a screenshot of each in `<dir>/shots`.
 */
export function beatSaver(page: Page, dir: string): SaveBeat {
  const shots = path.join(dir, 'shots')
  mkdirSync(shots, { recursive: true })
  return async (name) => {
    const size = page.viewportSize() ?? { width: 1180, height: 760 }
    await page.evaluate(() => window.__demoOverlay?.setVisible(false))
    await page.mouse.move(size.width - 1, size.height - 1)
    await page.waitForTimeout(250)
    await saveBeat(page, dir, name)
    await page.screenshot({ path: path.join(shots, `${name}.png`) })
    await page.evaluate(() => window.__demoOverlay?.setVisible(true))
    console.log(`beat ${name}`)
  }
}
