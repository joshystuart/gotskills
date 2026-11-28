import { afterEach, describe, expect, it } from 'vitest'
import { startDemoServer } from './demoServer.mjs'

let close: (() => Promise<void>) | undefined

afterEach(async () => {
  await close?.()
  close = undefined
})

describe('demo server', () => {
  it('serves the renderer with the demo flag on, on a port of its own', async () => {
    const server = await startDemoServer()
    close = server.close

    expect(server.url).toMatch(/^http:\/\/localhost:\d+\/$/)
    expect(server.url).not.toBe('http://localhost:1420/')
    const html = await (await fetch(server.url)).text()
    expect(html).toContain('<div id="root"></div>')
    const main = await (await fetch(new URL('src/main.tsx', server.url))).text()
    expect(main).toMatch(/"VITE_DEMO":\s*"1"/)
  })
})
