import { resolvePropertyLinkImages } from '../../functions/src/linksPropertyImages.mjs'
import { defaultCategories } from './categoryConfig'
export async function directoryRequest({ admin = false, body } = {}) {
  const base = import.meta.env.VITE_API_BASE_URL || '/api'
  const token = admin ? await (await import('../lib/adminAuth')).getAdminIdToken() : ''
  if (admin && !token) throw new Error('Please sign in to edit St. John Links.')
  const response = await fetch(`${base}/${admin ? 'admin/' : ''}sites/stjohnlinks/directory`, {
    method: body ? 'PUT' : 'GET',
    cache: 'no-store',
    headers: { ...(admin ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const payload = await response.json().catch(() => null)
  // Local-only read preview while the new Functions routes are not deployed.
  // Never substitute local settings or accept a write as a successful save.
  if (import.meta.env.DEV && [404, 503].includes(response.status) && !body) {
    const { buildSharedLinksCatalog, resolveLinksDirectory } = await import('../../functions/src/linksSharedCatalog.mjs')
    const { default: initialImport } = await import('../../functions/src/linksImportedEntries.json')
    if (response.status === 503) {
      return admin ? { categories: defaultCategories, entries: initialImport.entries, sharedEntries: [], settings: {}, revision: 0, readOnly: true, importReview: initialImport.review || [], importedAt: initialImport.scrapedAt } : { categories: defaultCategories, entries: resolveLinksDirectory([], initialImport.entries) }
    }
    const read = async (path) => {
      const result = await fetch(`${base}/${path}`, { cache: 'no-store' })
      if (!result.ok) throw new Error(`Unable to read shared directory source (${result.status}).`)
      return result.json()
    }
    const [inventory, propertyData, charterData] = await Promise.all([read('content/pages'), read('properties/summary'), read('charters')])
    const keys = new Set(['stJohnCarRentals', 'localAttractions', 'propertyForSale', 'passengerFerry', 'carBargeInformation', 'aboutUs', 'links', 'stJohnBook', 'art', 'jewelry', 'weddings', 'scubaDiving', 'information'])
    const pages = await Promise.all((inventory.pages || []).filter((page) => keys.has(page.key)).map(async (page) => ({ ...page, content: await read(`content/pages/${encodeURIComponent(page.key)}`) })))
    const sharedEntries = buildSharedLinksCatalog({ pages, properties: propertyData.properties, charters: charterData.charters })
    return admin ? { categories: defaultCategories, entries: initialImport.entries, sharedEntries, settings: {}, revision: 0, readOnly: true, importReview: initialImport.review || [], importedAt: initialImport.scrapedAt } : { categories: defaultCategories, entries: resolveLinksDirectory(sharedEntries, initialImport.entries) }
  }
  if (!response.ok) {
    const error = new Error(payload?.message || `Directory request failed (${response.status}).`)
    error.status = response.status
    throw error
  }
  return admin ? payload : { ...payload, entries: resolvePropertyLinkImages(payload?.entries || []) }
}

export async function linksMediaRequest(action = '', body) {
  const token = await (await import('../lib/adminAuth')).getAdminIdToken()
  if (!token) throw new Error('Please sign in to use St. John Links media.')
  const response = await fetch(`${import.meta.env.VITE_API_BASE_URL || '/api'}/admin/sites/stjohnlinks/media${action}`, {
    method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? {'Content-Type': 'application/json'} : {}) },
    ...(body ? {body: JSON.stringify(body)} : {}), cache: 'no-store',
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new Error(payload?.message || `Links media is unavailable (${response.status}). Deploy the updated API before using this library.`)
  return payload
}
