const { randomUUID } = require('node:crypto')
const { HttpError, getDb } = require('./firebaseAdmin')
const { collectStorageAssets } = require('./propertyDeletionAssets')

// Longer than the API's 540-second execution limit. A terminated request cannot
// leave editing blocked forever or overlap a later deletion after lease expiry.
const LEASE_MS = 660000

function needsContentMutationGate(path, method) {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
    && /^admin\/(?:properties(?:\/|$)|charters(?:\/|$)|content(?:\/|$)|media(?:\/|$)|seed-firestore$)/.test(path)
}

async function assertNoDeletedPropertyImages(value) {
  const assets = collectStorageAssets(value)
  const snapshots = await Promise.all([...assets.keys()].map((key) => getDb().collection('cmsDeletedPropertyMedia').doc(key).get()))
  if (snapshots.some((snapshot) => snapshot.exists)) {
    throw new HttpError(409, 'This content references an image removed with a deleted property. Replace that image before saving.')
  }
}

async function withContentMutationGate(exclusive, callback) {
  const db = getDb()
  const ref = db.collection('cmsOperationLocks').doc('content-media')
  const id = randomUUID()
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref)
    const leases = Object.fromEntries(Object.entries(snapshot.data()?.leases ?? {}).filter(([, lease]) => lease.expiresAt > Date.now()))
    if (Object.values(leases).some((lease) => exclusive || lease.exclusive)) {
      throw new HttpError(409, 'Content is being saved or property images are being deleted. Please retry shortly.')
    }
    leases[id] = { exclusive, expiresAt: Date.now() + LEASE_MS }
    transaction.set(ref, { leases })
  })
  try {
    return await callback()
  } finally {
    // Never overwrite leases acquired by another request while this one ran.
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref)
      const leases = { ...(snapshot.data()?.leases ?? {}) }
      delete leases[id]
      transaction.set(ref, { leases })
    })
  }
}

module.exports = { withContentMutationGate, needsContentMutationGate, assertNoDeletedPropertyImages }
