const { HttpError } = require('./firebaseAdmin')
const LINKS_MEDIA_ROOT = 'media/stjohnlinks'

function decoded(value) {
  let text = String(value ?? '').replace(/&#(?:x([0-9a-f]+)|(\d+));?/gi, (_, hex, dec) => String.fromCharCode(parseInt(hex || dec, hex ? 16 : 10))).replace(/&sol;/gi, '/')
  for (let i = 0; i < 4; i++) {
    let next
    try { next = decodeURIComponent(text) } catch {
      next = text.replace(/(?:%[0-9a-f]{2})+/gi, (part) => { try { return decodeURIComponent(part) } catch { return part } })
    }
    if (next === text) break
    text = next
  }
  return text.replace(/\\/g, '/').toLowerCase()
}

function isLinksMediaPath(value) {
  return /(?:^|[/'"(\s])media\/stjohnlinks(?:\/|$|[?'"\s)])/i.test(decoded(value))
}

function canAccessMedia(record, scope = 'rentals') {
  const privateRecord = [record?.storagePath, record?.folderPath, record?.managedUrl, record?.path].some(isLinksMediaPath)
  return scope === 'stjohnlinks' ? privateRecord && isLinksMediaPath(record?.storagePath || record?.path) : !privateRecord
}

function assertMediaScope(record, scope = 'rentals') {
  if (!canAccessMedia(record, scope)) throw new HttpError(403, 'This media is reserved for the St. John Links editor and cannot be used across editor boundaries.')
}

function assertFolderScope(path, scope = 'rentals') {
  if (isLinksMediaPath(path) !== (scope === 'stjohnlinks')) throw new HttpError(403, 'This folder is outside the current editor media library.')
}

function assertNoLinksMediaReferences(value) {
  if (typeof value === 'string' && isLinksMediaPath(value)) throw new HttpError(403, 'St. John Links media can only be used by the St. John Links editor.')
  if (Array.isArray(value)) value.forEach(assertNoLinksMediaReferences)
  else if (value && typeof value === 'object') Object.values(value).forEach(assertNoLinksMediaReferences)
}

module.exports = { LINKS_MEDIA_ROOT, isLinksMediaPath, canAccessMedia, assertMediaScope, assertFolderScope, assertNoLinksMediaReferences }
