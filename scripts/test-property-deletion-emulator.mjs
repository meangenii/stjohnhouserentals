import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../functions/package.json', import.meta.url))
const { initializeApp } = require('firebase-admin/app')
const { getFirestore } = require('firebase-admin/firestore')
const { getStorage } = require('firebase-admin/storage')
const { getAuth } = require('firebase-admin/auth')
const sharp = require('sharp')
const projectId = process.env.GCLOUD_PROJECT
assert.match(projectId || '', /^demo-/, 'Deletion tests must use an isolated demo project.')
for (const key of ['FIREBASE_EMULATOR_HUB', 'FIREBASE_AUTH_EMULATOR_HOST', 'FIRESTORE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST']) {
  assert.match(process.env[key] || '', /^(?:127\.0\.0\.1|localhost):\d+$/, `${key} must point to localhost.`)
}
const base = `http://127.0.0.1:5001/${projectId}/us-central1/siteApi`
let token = ''
async function api(path, body, authenticated = true) {
  const response = await fetch(`${base}/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(authenticated && token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, payload: await response.json() }
}
assert.equal((await api('admin/properties/delete', { originalSlug: 'deletion-fixture' }, false)).status, 401)
const signUp = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=local-only`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'property-deletion@example.test', password: 'Local-test-password-123', returnSecureToken: true }),
})
assert.equal(signUp.status, 200)
const signedUp = await signUp.json()
token = signedUp.idToken
const health = await api('health')
const app = initializeApp({ projectId, storageBucket: `${projectId}.appspot.com` }, 'property-deletion-test')
const db = getFirestore(app, health.payload.databaseId)
await getAuth(app).setCustomUserClaims(signedUp.localId, { cmsAdmin: true })
const signIn = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-only`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'property-deletion@example.test', password: 'Local-test-password-123', returnSecureToken: true }),
})
assert.equal(signIn.status, 200)
token = (await signIn.json()).idToken
const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#aa6633' } }).png().toBuffer()
async function upload(name) {
  const result = await api('admin/media/upload', { fileName: name, folderPath: 'media/deletion-fixture', contentType: 'image/png', dataBase64: png.toString('base64') })
  assert.equal(result.status, 200, JSON.stringify(result.payload))
  return result.payload.media
}
const own = await upload('own.png')
const shared = await upload('shared.png')
const unindexed = await upload('unindexed.png')
// Fixture mutation is restricted to the demo Firestore emulator asserted above.
await db.collection('cmsMediaLibrary').doc(unindexed.id).delete()
const draft = { slug: 'deletion-fixture', name: 'Deletion fixture', heroImage: { url: own.managedUrl }, gallery: [{ url: shared.managedUrl }, { url: unindexed.managedUrl }] }
const saved = await api('admin/properties', { draft })
assert.equal(saved.status, 200, JSON.stringify(saved.payload))
const savedAt = saved.payload.property.publication.savedAt
const other = await api('admin/properties', { draft: { slug: 'deletion-shared', name: 'Shared image fixture', heroImage: { url: shared.managedUrl } } })
assert.equal(other.status, 200, JSON.stringify(other.payload))
assert.equal((await api('admin/properties/delete', { originalSlug: draft.slug })).status, 400)
assert.equal((await api('admin/properties/delete', { originalSlug: draft.slug, expectedUpdatedAt: savedAt - 1 })).status, 409)
const lock = db.collection('cmsOperationLocks').doc('content-media')
await lock.set({ leases: { fixture: { exclusive: false, expiresAt: Date.now() + 60000 } } })
assert.equal((await api('admin/properties/delete', { originalSlug: draft.slug, expectedUpdatedAt: savedAt })).status, 409, 'Deletion must wait for an active content save.')
await lock.set({ leases: { fixture: { exclusive: true, expiresAt: Date.now() + 60000 } } })
assert.equal((await api('admin/properties', { draft: { slug: 'blocked', name: 'Blocked' } })).status, 409, 'New content references must be blocked during deletion.')
await lock.set({ leases: { fixture: { exclusive: true, expiresAt: Date.now() - 1 } } })
const result = await api('admin/properties/delete', { originalSlug: draft.slug, expectedUpdatedAt: savedAt })
assert.equal(result.status, 200, JSON.stringify(result.payload))
assert.equal(result.payload.deleted.deletedImages, 2)
assert.equal(result.payload.deleted.sharedImages, 1)
const bucket = getStorage(app).bucket(own.bucket)
assert.equal((await bucket.file(own.storagePath).exists())[0], false)
assert.equal((await bucket.file(unindexed.storagePath).exists())[0], false)
assert.equal((await bucket.file(shared.storagePath).exists())[0], true)
assert.equal((await db.collection('cmsMediaLibrary').doc(own.id).get()).exists, false)
assert.equal((await db.collection('cmsMediaLibrary').doc(shared.id).get()).exists, true)
const tombstone = (await db.collection('cmsProperties').doc(draft.slug).get()).data()
assert.equal(tombstone.deleted, true)
assert.equal(tombstone.draft, null)
assert.equal(tombstone.deletionBackup.images.length, 2)
for (const image of tombstone.deletionBackup.images) {
  const backup = bucket.file(image.backupPath)
  const [metadata] = await backup.getMetadata()
  assert.ok(!metadata.metadata?.firebaseStorageDownloadTokens, 'Recovery copies must not retain public download tokens.')
  assert.ok((await backup.download())[0].length > 0)
}
const catalog = await api('admin/properties/catalog')
assert.ok(!catalog.payload.properties.some((property) => property.slug === draft.slug))
assert.equal((await api(`admin/properties/${draft.slug}`)).status, 404)
const retry = await api('admin/properties/delete', { originalSlug: draft.slug, expectedUpdatedAt: savedAt })
assert.equal(retry.status, 200, JSON.stringify(retry.payload))
const staleImage = await api('admin/properties', { draft: { slug: 'stale-image', name: 'Stale image', heroImage: { url: own.managedUrl } } })
assert.equal(staleImage.status, 409, 'Old editor drafts must not reuse deleted URLs.')
const next = await api('admin/properties', { draft: { slug: 'after-deletion', name: 'After deletion' } })
assert.equal(next.status, 200, JSON.stringify(next.payload))
assert.equal((await db.collection('cmsProperties').doc(draft.slug).get()).data().deleted, true)
console.log('Property deletion emulator workflow passed: authentication, version checks, concurrent writes, indexed/pasted images, shared images, private backups, retries, stale references, and seed protection.')
