const { createHash } = require('node:crypto')
const { getExpectedStorageBucket } = require('./imagePolicy')
const { canAccessMedia } = require('./mediaScope')

function assetKey(asset) {
  return createHash('sha256').update(`${asset.bucket}/${asset.storagePath}`).digest('hex')
}

function collectStorageAssets(value) {
  const assets = new Map()
  function visit(entry) {
    if (Array.isArray(entry)) return entry.forEach(visit)
    if (entry && typeof entry === 'object') return Object.values(entry).forEach(visit)
    if (typeof entry !== 'string') return
    for (const match of entry.matchAll(/https:\/\/(?:firebasestorage\.googleapis\.com|storage\.googleapis\.com)\/[^\s"'<>\\]+/g)) {
      try {
        const url = new URL(match[0].replaceAll('&amp;', '&'))
        const parts = url.hostname === 'firebasestorage.googleapis.com'
          ? url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/)
          : url.pathname.match(/^\/([^/]+)\/(.+)$/)
        if (!parts) continue
        const asset = { bucket: decodeURIComponent(parts[1]), storagePath: decodeURIComponent(parts[2]) }
        if (asset.bucket !== getExpectedStorageBucket() || !asset.storagePath.startsWith('media/') || !canAccessMedia(asset)) continue
        assets.set(assetKey(asset), asset)
      } catch { /* External or malformed references are never deletion targets. */ }
    }
  }
  visit(value)
  return assets
}

module.exports = { assetKey, collectStorageAssets }
