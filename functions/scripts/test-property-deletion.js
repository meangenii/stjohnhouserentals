const assert = require('node:assert/strict')
const Module = require('node:module')
const originalLoad = Module._load
let staging = false
let fail = false
let deleted = []
let records
let files
let backups
class HttpError extends Error { constructor(status, message) { super(message); this.status = status } }
const snapshot = (id, data) => ({ id, exists: Boolean(data), data: () => data })
const db = {
  collection(name) {
    return {
      doc(id) { return { name, id, async get() { return snapshot(id, records[name]?.[id]) }, async set(data) { records[name] ??= {}; records[name][id] = data }, async delete() { delete records[name][id] } } },
      async get() { return { docs: Object.entries(records[name] || {}).map(([id, data]) => snapshot(id, data)) } },
    }
  },
  async runTransaction(callback) {
    return callback({
      async get(ref) { return snapshot(ref.id, records[ref.name]?.[ref.id]) },
      update(ref, patch) { Object.assign(records[ref.name][ref.id], patch) },
    })
  },
}
Module._load = function (name, parent, ...args) {
  if (parent?.filename.endsWith('propertyDeletion.js') && name === './firebaseAdmin') return {
    HttpError, getDb: () => db, hasExpectedUpdatedAt: (value) => value !== undefined && value !== null,
    getStorageBucket: () => ({ file(path) { return {
      async getMetadata() { if (!files.has(path)) throw Object.assign(new Error('Missing'), { code: 404 }); return [{ generation: '1' }] },
      async exists() { return [backups.has(path)] },
      async copy(destination) {
        if (fail) throw new Error('Storage unavailable')
        backups.add(destination.path)
      },
      async delete() { deleted.push(path); files.delete(path) },
      path,
    } } }), getServerTimestamp: () => 123, isStagingRuntime: () => staging,
    assertExpectedUpdatedAtMatches(actual, expected, conflict) { if (actual !== expected) throw conflict() },
  }
  if (name === './imagePolicy' && /propertyDeletion(?:Assets)?\.js$/.test(parent?.filename || '')) return { getExpectedStorageBucket: () => 'test-bucket' }
  return originalLoad.call(this, name, parent, ...args)
}
const { deletePropertyRecord, includesAsset } = require('../src/propertyDeletion')
Module._load = originalLoad
function reset() {
  staging = false; fail = false; deleted = []; files = new Set(['media/only.jpg', 'media/shared.jpg']); backups = new Set()
  records = {
    cmsProperties: { house: { draft: { heroImage: { src: 'https://host/media/only.jpg?token=a' } }, published: { gallery: [{ src: 'https://host/media/shared.jpg' }] }, updatedAt: 10 }, other: { published: { image: 'https://host/media/shared.jpg?token=b' } } },
    cmsMediaLibrary: {
      only: { storagePath: 'media/only.jpg', managedUrl: 'https://host/media/only.jpg?token=c' },
      shared: { storagePath: 'media/shared.jpg', managedUrl: 'https://host/media/shared.jpg' },
      unrelated: { storagePath: 'media/else.jpg' },
    },
  }
}
async function main() {
  assert.equal(includesAsset({ image: 'https://firebasestorage.googleapis.com/v0/b/bucket/o/media%2Fhouse.jpg?alt=media&token=other' }, { storagePath: 'media/house.jpg' }), true)
  assert.equal(includesAsset({ image: 'https://host/media/house.jpg.backup' }, { storagePath: 'media/house.jpg' }), false)

  reset()
  await assert.rejects(deletePropertyRecord('house', { uid: 'admin' }), { status: 400 })
  reset(); staging = true
  await assert.rejects(deletePropertyRecord('house', { uid: 'admin' }, 10), { status: 403 })
  assert.equal(records.cmsProperties.house.deletionPending, undefined)
  reset()
  await assert.rejects(deletePropertyRecord('house', { uid: 'admin' }, 9), { status: 409 })
  assert.deepEqual(deleted, [])
  reset(); fail = true
  records.cmsProperties.archived = { deleted: true, draft: null, published: null, deletionBackup: { draft: { image: 'https://host/media/only.jpg' } } }
  await assert.rejects(deletePropertyRecord('house', { uid: 'admin' }, 10), /Storage unavailable/)
  assert.equal(records.cmsProperties.house.deletionPending, true)
  assert.ok(records.cmsProperties.house.draft)
  fail = false
  const result = await deletePropertyRecord('house', { uid: 'admin' }, 10)
  assert.deepEqual(result, { slug: 'house', deletedImages: 1, sharedImages: 1 })
  assert.deepEqual(deleted, ['media/only.jpg'])
  assert.equal(backups.size, 1)
  assert.equal(Object.keys(records.cmsDeletedPropertyMedia).length, 1)
  assert.ok(records.cmsProperties.house.deletionBackup.draft)
  assert.equal(records.cmsProperties.house.deleted, true)
  assert.equal(records.cmsProperties.house.draft, null)
  await deletePropertyRecord('house', { uid: 'admin' }, 10)
  assert.deepEqual(deleted, ['media/only.jpg'])
  reset()
  records.cmsProperties.house.draft.heroImage.src = 'https://firebasestorage.googleapis.com/v0/b/test-bucket/o/media%2Funindexed.jpg?alt=media'
  files.add('media/unindexed.jpg')
  const pasted = await deletePropertyRecord('house', { uid: 'admin' }, 10)
  assert.equal(pasted.deletedImages, 1)
  assert.deepEqual(deleted, ['media/unindexed.jpg'])
  console.log('Property deletion tests passed (staging, conflicts, cleanup retry, shared media, tombstone, repeated deletion).')
}
main().catch((error) => { console.error(error); process.exitCode = 1 })
