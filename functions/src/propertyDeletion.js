const { HttpError, getDb, getServerTimestamp, assertExpectedUpdatedAtMatches, isStagingRuntime, getStorageBucket, hasExpectedUpdatedAt } = require('./firebaseAdmin')
const { canAccessMedia } = require('./mediaScope')
const { assetKey, collectStorageAssets } = require('./propertyDeletionAssets')
const { getExpectedStorageBucket } = require('./imagePolicy')

function includesAsset(value, asset) {
  let text = JSON.stringify(value ?? null)
  try { text = decodeURIComponent(text) } catch { /* Keep unencoded content searchable. */ }
  return [asset.managedUrl?.split('?')[0], asset.storagePath].filter(Boolean).some((needle) => {
    let decoded = needle
    try { decoded = decodeURIComponent(needle) } catch { /* Preserve malformed legacy paths. */ }
    const escaped = decoded.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`${escaped}(?=$|[?\\s"'<>#)\\\\])`).test(text)
  })
}

async function deletePropertyRecord(originalSlug, actor, expectedUpdatedAt) {
  if (isStagingRuntime()) throw new HttpError(403, 'Property deletion is disabled on staging because media storage is shared.')
  const slug = String(originalSlug ?? '').trim()
  if (!slug || slug.includes('/')) throw new HttpError(400, 'A valid property identifier is required.')
  const db = getDb()
  const ref = db.collection('cmsProperties').doc(slug)
  // Keep the source while cleanup is pending so failures can be retried from the editor.
  const source = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref)
    if (!snapshot.exists) throw new HttpError(404, 'Property not found.')
    const data = snapshot.data()
    if (!data.deletionPending && !data.deleted) {
      if (!hasExpectedUpdatedAt(expectedUpdatedAt)) throw new HttpError(400, 'Reload the property before deleting it; a saved version is required.')
      assertExpectedUpdatedAtMatches(data.updatedAt, expectedUpdatedAt, () => new HttpError(409, 'This property changed. Reload before deleting it.'))
      transaction.update(ref, { deletionPending: true, deletedBy: actor.email || actor.uid })
    }
    return data
  })
  if (source.deleted) return { slug, deletedImages: 0, sharedImages: 0 }

  const collections = ['cmsProperties', 'cmsCharters', 'cmsStructuredPages', 'cmsSiteContent']
  const [media, ...snapshots] = await Promise.all([
    db.collection('cmsMediaLibrary').get(),
    ...collections.map((name) => db.collection(name).get()),
  ])
  const otherContent = snapshots.flatMap((snapshot, index) => snapshot.docs
    .filter((doc) => !(index === 0 && (doc.id === slug || doc.data()?.deleted)))
    .map((doc) => doc.data()))
  const candidates = collectStorageAssets(source)
  // Include cataloged references as well as Firebase URLs pasted into the editor.
  for (const doc of media.docs) {
    const asset = doc.data()
    if (!canAccessMedia(asset) || !includesAsset(source, asset)) continue
    const candidate = { bucket: asset.bucket || getExpectedStorageBucket(), storagePath: asset.storagePath }
    if (candidate.bucket !== getExpectedStorageBucket() || !candidate.storagePath?.startsWith('media/')) {
      throw new HttpError(409, 'An associated image has an unsafe storage path. Resolve it before retrying deletion.')
    }
    candidates.set(assetKey(candidate), candidate)
  }
  let deletedImages = 0
  let sharedImages = 0
  const cleanup = []
  for (const [key, asset] of candidates) {
    if (otherContent.some((content) => includesAsset(content, asset))) {
      sharedImages += 1
      continue
    }
    const bucket = getStorageBucket(asset.bucket)
    const file = bucket.file(asset.storagePath)
    let metadata
    try {
      const result = await file.getMetadata()
      metadata = result[0]
    } catch (error) {
      if (Number(error.code) !== 404) throw error
    }
    const generation = metadata?.generation
    const marker = db.collection('cmsDeletedPropertyMedia').doc(key)
    const previous = (await marker.get()).data()
    const backupPath = generation
      ? `private/property-deletions/${encodeURIComponent(slug)}/${key}/${generation}`
      : previous?.backupPath || ''
    if (generation) {
      const backup = bucket.file(backupPath)
      const [exists] = await backup.exists()
      if (!exists) {
        // Pin the source generation; a concurrent storage overwrite must never
        // cause us to remove bytes that were not copied to private recovery.
        await bucket.file(asset.storagePath, { generation }).copy(backup, {
          preconditionOpts: { ifGenerationMatch: 0 },
          metadata: { metadata: { firebaseStorageDownloadTokens: '' } },
        })
      }
    }
    // A durable marker also prevents an old editor draft from reusing a deleted URL.
    await marker.set({
      ...asset, backupPath, propertySlug: slug, deletedAt: getServerTimestamp(),
    })
    if (generation) await file.delete({ ignoreNotFound: true, ifGenerationMatch: generation })
    for (const doc of media.docs) {
      const record = doc.data()
      if ((record.bucket || getExpectedStorageBucket()) === asset.bucket && record.storagePath === asset.storagePath) {
        await db.collection('cmsMediaLibrary').doc(doc.id).delete()
      }
    }
    cleanup.push({ ...asset, backupPath })
    deletedImages += 1
  }
  // Keep a private recovery record and an empty envelope to prevent auto-seeding.
  await ref.set({
    draft: null, published: null, deleted: true,
    deletedBy: actor.email || actor.uid, deletedAt: getServerTimestamp(),
    deletionBackup: { draft: source.draft ?? null, published: source.published ?? null, images: cleanup },
  })
  return { slug, deletedImages, sharedImages }
}

module.exports = { deletePropertyRecord, includesAsset }
