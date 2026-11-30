import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { linksStylesPlugin } from './vite-links-styles.mjs'

const id = fileURLToPath(new URL('../src/stjohnlinks/links.css', import.meta.url))
let attempts = 0
const plugin = linksStylesPlugin(async () => {
  attempts++
  if (attempts < 3) throw Object.assign(new Error('Locked'), { code: 'EBUSY' })
  return 'body { color: black; }'
})
assert.equal(await plugin.load(id), 'body { color: black; }')
assert.equal(attempts, 3)
assert.equal(await plugin.load('/another/file.css'), null)
assert.equal(attempts, 3)
const missing = Object.assign(new Error('Missing'), { code: 'ENOENT' })
await assert.rejects(linksStylesPlugin(async () => { throw missing }).load(id), (error) => error === missing)
let permanentAttempts = 0
await assert.rejects(linksStylesPlugin(async () => {
  permanentAttempts++
  throw Object.assign(new Error('Still locked'), { code: 'EBUSY' })
}).load(id), (error) => error.code === 'EBUSY')
assert.equal(permanentAttempts, 6)
console.log('Stylesheet lock: transient recovery, bounded retries, unrelated paths, and error propagation passed.')
