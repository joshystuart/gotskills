import { readFileSync } from 'node:fs'
import path from 'node:path'

const appRoot = path.resolve(import.meta.dirname, '../..')

interface TauriConfig {
  app: { windows: { width: number; height: number }[] }
}

/** The main window's size from `tauri.conf.json`, which demo recordings use as their viewport. */
export function mainWindowSize(): { width: number; height: number } {
  const config: TauriConfig = JSON.parse(
    readFileSync(path.join(appRoot, 'src-tauri/tauri.conf.json'), 'utf8')
  )
  const [main] = config.app.windows
  return { width: main.width, height: main.height }
}
