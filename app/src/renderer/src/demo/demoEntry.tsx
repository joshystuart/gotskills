import React from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '../App'
import type { RegistryRecord } from '../../../shared/ipc'
import { seedFromSearch } from './demoSeed'
import { createFakeBackend } from './fakeBackend'
import { createNativeStandIns } from './nativeStandIns'
import { seeds } from './seeds'
import './standIns.css'

/** Render the app on the fake backend, seeded from `?seed=`, with HTML stand-ins for native UI. */
export function renderDemo(root: HTMLElement): void {
  const seed = seeds[seedFromSearch(window.location.search)]
  let listRegistries: () => Promise<RegistryRecord[]> = async () => []
  const standIns = createNativeStandIns(document, {
    listRegistries: () => listRegistries(),
    localFolders: seed.remotes
      .filter((remote) => remote.source === 'local')
      .map((remote) => remote.url),
  })
  const api = createFakeBackend(seed, { nativeUi: standIns })
  listRegistries = api.listRegistries
  standIns.install()
  document.documentElement.dataset.demo = 'true'
  createRoot(root).render(
    <React.StrictMode>
      <App api={api} />
    </React.StrictMode>
  )
}
