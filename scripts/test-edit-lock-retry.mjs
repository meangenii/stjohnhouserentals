import assert from 'node:assert/strict'
import { retryEditLock } from '../src/lib/editLockRetry.js'

let calls = 0
const delays = []
assert.equal(await retryEditLock(async () => {
  calls += 1
  if (calls < 4) throw Object.assign(new Error('Internal Error'), { status: 500 })
  return 'locked'
}, { wait: async (ms) => delays.push(ms) }), 'locked')
assert.equal(calls, 4)
assert.deepEqual(delays, [500, 1000, 2000])

for (const status of [400, 401, 403, 409, 500]) {
  calls = 0
  await assert.rejects(retryEditLock(async () => {
    calls += 1
    throw Object.assign(new Error('failed'), { status })
  }, { wait: async () => {} }), /failed/)
  assert.equal(calls, status === 500 ? 4 : 1)
}
let cancelled = false
calls = 0
await retryEditLock(async () => {
  calls += 1
  throw new TypeError('Failed to fetch')
}, { isCancelled: () => cancelled, wait: async () => { cancelled = true } })
assert.equal(calls, 1, 'Leaving the editor cancels pending retries')
console.log('Edit lock retry tests passed.')
