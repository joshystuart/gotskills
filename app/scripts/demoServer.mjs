import { createServer as createNetServer } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** @returns {Promise<number>} a port nothing is listening on right now */
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

/**
 * Start Vite on a free port with the demo flag set, so the app runs on the fake backend.
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
export async function startDemoServer() {
  process.env.VITE_DEMO = '1'
  const port = await freePort()
  const server = await createServer({
    configFile: path.join(appRoot, 'vite.config.mts'),
    logLevel: 'warn',
    server: { port, strictPort: true, host: 'localhost' },
  })
  await server.listen()
  return { url: `http://localhost:${port}/`, close: () => server.close() }
}
