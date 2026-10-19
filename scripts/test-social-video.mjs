import assert from 'node:assert/strict'
import { getSocialVideoContentType, getSocialVideoWarnings, uploadSocialVideoFile } from '../src/lib/socialVideo.js'

const file = { name: 'villa.mp4', type: 'video/mp4', size: 20000000 }
assert.equal(getSocialVideoContentType(file), 'video/mp4')
assert.equal(getSocialVideoContentType({ name: 'villa.MOV', type: '' }), 'video/quicktime')
assert.deepEqual(getSocialVideoWarnings(file, { duration: 30, width: 1080 }, { instagram: true }), [])
const warnings = getSocialVideoWarnings({ name: 'villa.webm', size: 400000000 }, { duration: 901, width: 3840 }, { instagram: true })
assert.equal(warnings.length, 4)
assert.ok(warnings.some((warning) => warning.includes('format')))
assert.ok(warnings.some((warning) => warning.includes('300 MB')))
assert.ok(warnings.some((warning) => warning.includes('15 minutes')))
assert.ok(warnings.some((warning) => warning.includes('1920')))
assert.deepEqual(getSocialVideoWarnings({ ...file, size: 400000000 }, { duration: 901, width: 3840 }, { facebook: true }), [])
assert.equal(getSocialVideoWarnings(file, { duration: 2 }, { instagram: true }).length, 1)
assert.equal(getSocialVideoWarnings(file, { unreadable: true }, { facebook: true }).length, 1)
assert.equal(getSocialVideoWarnings({ ...file, size: 0 }, null, {}).length, 1)
assert.equal(getSocialVideoWarnings({ ...file, size: 2000000000 }, null, { facebook: true }).length, 1)
assert.deepEqual(getSocialVideoWarnings(null, null, {}), [])
const originalXhr = globalThis.XMLHttpRequest
let uploadStatus = 200
let progress = 0
globalThis.XMLHttpRequest = class {
  upload = {}
  open(method, url) {
    assert.equal(method, 'PUT')
    assert.equal(url, 'https://storage.googleapis.com/upload/session')
  }
  setRequestHeader(name, value) {
    assert.equal(name, 'Content-Type')
    assert.equal(value, 'video/mp4')
  }
  send(body) {
    assert.equal(body, file, 'Upload must send the original file unchanged')
    this.upload.onprogress({ lengthComputable: true, loaded: 1, total: 2 })
    this.status = uploadStatus
    this.onload()
  }
}
try {
  await uploadSocialVideoFile(file, 'https://storage.googleapis.com/upload/session', (value) => { progress = value })
  assert.equal(progress, 50)
  uploadStatus = 403
  await assert.rejects(() => uploadSocialVideoFile(file, 'https://storage.googleapis.com/upload/session'), /upload failed/)
} finally {
  if (originalXhr) globalThis.XMLHttpRequest = originalXhr
  else delete globalThis.XMLHttpRequest
}
console.log('Browser social video warning checks passed.')
