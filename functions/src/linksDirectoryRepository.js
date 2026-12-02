const { HttpError, getDb, getServerTimestamp } = require('./firebaseAdmin')
const { getSharedLinksCatalog } = require('./linksSharedSources')
const initialImport = require('./linksImportedEntries.json')
const { defaultCategories, normalizeCategories, assertLinksImage } = require('./linksCategorySchema')

const CATEGORY_IDS = new Set(['charter-boats', 'weddings', 'information', 'car-rentals', 'vacation-rentals', 'property-for-sale', 'dining-st-john', 'ferry-and-barges', 'scuba-diving'])
// Fixed site path: callers cannot select another site's documents or collections.
function directoryRef() { return getDb().collection('cmsSites').doc('stjohnlinks').collection('content').doc('directory') }

function safeUrl(value, optional = false) {
  if (optional && !value) return ''
  try {
    const url = new URL(value)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Unsafe URL')
    return url.href
  } catch { throw new HttpError(400, 'Links and images must use valid http or https URLs without credentials.') }
}

function normalizeDirectoryEntries(entries, categoryIds = CATEGORY_IDS) {
  if (!Array.isArray(entries) || entries.length > 300) throw new HttpError(400, 'Provide up to 300 directory entries.')
  const ids = new Set()
  return entries.map((entry) => {
    if (!entry || typeof entry !== 'object') throw new HttpError(400, 'Invalid directory entry.')
    const text = (key, max) => {
      if (typeof entry[key] !== 'string' || entry[key].length > max) throw new HttpError(400, `Invalid ${key}.`)
      return entry[key].trim()
    }
    const id = text('id', 80)
    const title = text('title', 120)
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id) || !title || !categoryIds.has(entry.category) || typeof entry.published !== 'boolean') throw new HttpError(400, 'Entries require a unique ID, name, valid category, and publication status.')
    ids.add(id)
    const phones = entry.phones ?? []
    if (!Array.isArray(phones) || phones.length > 8 || phones.some((phone) => typeof phone !== 'string' || phone.length > 80)) throw new HttpError(400, 'Provide up to eight phone numbers.')
    const optionalText = (key, max) => entry[key] === undefined ? '' : text(key, max)
    const email = optionalText('email', 200)
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Provide a valid email address.')
    return { id, title, category: entry.category, section: optionalText('section', 80), description: text('description', 600), url: safeUrl(text('url', 2000), true), imageUrl: assertLinksImage(safeUrl(text('imageUrl', 2000), true)), phones: phones.map((phone) => phone.trim()).filter(Boolean), email, location: optionalText('location', 240), published: entry.published }
  })
}

function normalizeDirectorySettings(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Invalid directory settings.')
  const list = (key, sharedOnly) => {
    const ids = value[key] ?? []
    if (!Array.isArray(ids) || ids.length > 5000 || ids.some((id) => typeof id !== 'string' || id.length > 200 || !/^[a-zA-Z0-9_-]+$/.test(id) || (sharedOnly && !id.startsWith('shared-')))) throw new HttpError(400, `Invalid ${key}.`)
    return [...new Set(ids)]
  }
  return { excludedSharedIds: list('excludedSharedIds', true), order: list('order', false) }
}

function directoryPublication(data = {}) {
  const snapshot = (prefix) => {
    const categories = normalizeCategories(data[`${prefix}Categories`] ?? defaultCategories)
    return {
      entries: normalizeDirectoryEntries(data[`${prefix}Entries`] ?? initialImport.entries, new Set(categories.map((category) => category.id))),
      categories,
      settings: normalizeDirectorySettings(data[`${prefix}Settings`] || {}),
    }
  }
  return {
    hasUnpublishedChanges: JSON.stringify(snapshot('draft')) !== JSON.stringify(snapshot('published')),
    savedAt: data.updatedAt ?? null,
    publishedAt: data.publishedAt ?? null,
  }
}

async function getLinksDirectory(admin = false) {
  const [snapshot, sharedEntries, { resolveLinksDirectory }] = await Promise.all([directoryRef().get(), getSharedLinksCatalog(), import('./linksSharedCatalog.mjs')])
  const data = snapshot.data() || {}
  if (admin) return { publication: directoryPublication(data), entries: data.draftEntries ?? initialImport.entries, sharedEntries, categories: data.draftCategories ?? defaultCategories, settings: data.draftSettings || {}, revision: data.revision || 0, importReview: initialImport.review || [], importedAt: initialImport.scrapedAt }
  // Never fall back to drafts, including on the first publication.
  const categories = (data.publishedCategories ?? defaultCategories).filter((category) => category.visible)
  const visible = new Set(categories.map((category) => category.id))
  return { categories, entries: resolveLinksDirectory(sharedEntries, data.publishedEntries ?? initialImport.entries, data.publishedSettings || {}).filter((entry) => visible.has(entry.category)) }
}

async function saveLinksDirectory(input, user) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Provide valid directory settings.')
  const settingsInput = input?.settings === undefined ? null : normalizeDirectorySettings(input.settings)
  if (!Number.isSafeInteger(input.revision) || input.revision < 0 || typeof input.publish !== 'boolean') throw new HttpError(400, 'Provide a valid revision and publication action.')
  const ref = directoryRef()
  return getDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref)
    const current = snapshot.data() || {}
    if ((current.revision || 0) !== input.revision) throw new HttpError(409, 'Another administrator changed this directory. Reload before editing again.')
    if (input.publish && ['entries', 'categories', 'settings'].some((key) => Object.hasOwn(input, key))) throw new HttpError(400, 'Save the draft before publishing. Publication accepts only the saved revision.')
    if (input.publish && !Array.isArray(current.draftEntries)) throw new HttpError(409, 'Save a draft before publishing it live.')
    const revision = input.revision + 1
    const previousCategories = current.draftCategories ?? defaultCategories
    const categories = normalizeCategories(input.publish ? previousCategories : input.categories ?? previousCategories, { publish: input.publish })
    if (previousCategories.some((category) => !categories.some((next) => next.id === category.id))) throw new HttpError(400, 'Hide existing categories instead of removing them.')
    const entries = normalizeDirectoryEntries(input.publish ? current.draftEntries : input.entries, new Set(categories.map((category) => category.id)))
    const settings = input.publish ? normalizeDirectorySettings(current.draftSettings || {}) : settingsInput || normalizeDirectorySettings(current.draftSettings || {})
    const change = input.publish ? {
      publishedEntries: entries, publishedSettings: settings, publishedCategories: categories,
      publishedBy: user.uid, publishedAt: getServerTimestamp(), revision,
    } : {
      draftEntries: entries, draftSettings: settings, draftCategories: categories,
      revision, updatedBy: user.uid, updatedAt: getServerTimestamp(),
    }
    transaction.set(ref, change, { merge: true })
    return { entries, settings, categories, revision, publication: directoryPublication({ ...current, ...change }) }
  })
}

module.exports = { getLinksDirectory, saveLinksDirectory, normalizeDirectoryEntries, normalizeDirectorySettings }
