import { startDemoServer } from './demoServer.mjs'

const { url } = await startDemoServer()
console.log(`Got Skills demo on mock data: ${url}`)
console.log(`Pick a seed with ${url}?seed=empty`)
