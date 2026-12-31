import { cp, mkdir, readFile } from 'node:fs/promises'

const { version } = JSON.parse(await readFile(new URL('../node_modules/@mediapipe/tasks-vision/package.json', import.meta.url)))
const target = new URL(`../public/vision/${version}/`, import.meta.url)
await mkdir(target, { recursive: true })
await cp(new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url), target, { recursive: true })
