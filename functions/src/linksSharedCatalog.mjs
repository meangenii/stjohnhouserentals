import { resolvePropertyLinkImages } from './linksPropertyImages.mjs'
const ORIGIN = 'https://www.stjohnhouserentals.com'
export const LINK_CATEGORIES = ['charter-boats', 'weddings', 'information', 'car-rentals', 'vacation-rentals', 'property-for-sale', 'dining-st-john', 'ferry-and-barges', 'scuba-diving']

export function plainText(value) {
  return String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/gi, '&').replace(/&nbsp;/gi, ' ').replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"').replace(/\s+/g, ' ').trim()
}

export function publicUrl(value) {
  if (!value || typeof value !== 'string') return ''
  try {
    const url = new URL(value, ORIGIN)
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : ''
  } catch { return '' }
}

function stableId(category, source, identity) {
  let hash = 2166136261
  for (const character of `${source}:${identity}`.normalize('NFKC').toLowerCase()) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0
  return `shared-${category}-${source.replace(/[^a-zA-Z0-9_-]/g, '-')}-${hash.toString(36)}`
}

export function buildSharedLinksCatalog({ pages = [], properties = [], charters = [] } = {}) {
  const entries = []
  const add = (category, source, sourceLabel, record, identity) => {
    if (!record || record.active === false || record.published === false) return
    const title = plainText(record.title || record.name)
    if (!title) return
    const phones = (Array.isArray(record.phones) ? record.phones : [record.phone || record.phoneNumber]).filter((phone) => typeof phone === 'string' && phone.replace(/\D/g, '').length >= 7).map(plainText)
    entries.push({
      id: stableId(category, source, identity || record.id || title), category, title,
      url: publicUrl(record.website?.href || record.website || record.url || record.path),
      description: plainText(record.description || record.shortDescription || record.cuisine).slice(0, 600),
      imageUrl: publicUrl(record.imageUrl || record.heroImage?.url || record.image?.url),
      phones, email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email || '') ? record.email : '',
      location: plainText(record.location), section: plainText(record.section), published: true, sourceLabel, sourceKey: source,
    })
  }
  for (const record of properties) add('vacation-rentals', 'properties', 'Rental properties', { ...record, url: record.path || `/rental-properties/${record.slug}`, description: record.shortDescription }, record.id || record.slug)
  for (const record of charters) add('charter-boats', 'charters', 'Charter boats', { ...record, url: record.website || record.path || `/charter-boat-rentals/${record.slug}` }, record.id || record.slug)
  for (const envelope of pages) {
    const page = envelope.content || envelope
    const key = envelope.key || page.key
    const sourceLabel = plainText(page.navLabel || page.title || envelope.title || key)
    const pageUrl = publicUrl(page.path || envelope.path)
    if (key === 'stJohnCarRentals') {
      for (const company of page.directory?.companies || []) add('car-rentals', key, sourceLabel, company)
    }
    if (key === 'localAttractions') {
      for (const section of page.dining?.sections || []) for (const restaurant of section.restaurants || []) add('dining-st-john', key, sourceLabel, { ...restaurant, location: restaurant.location || section.title })
    }
    if (key === 'propertyForSale' && page.details?.contact) {
      const contact = page.details.contact
      add('property-for-sale', key, sourceLabel, { ...contact, description: contact.role, image: page.details.image || page.hero?.image })
    }
    if (key === 'carBargeInformation') {
      for (const operator of page.operators || []) add('ferry-and-barges', key, sourceLabel, { title: operator.title, website: operator.rates?.url, phone: operator.meta?.phone, image: operator.image, description: operator.meta?.names, location: operator.meta?.travelTime ? `Travel time: ${operator.meta.travelTime}` : '' }, operator.id || operator.title)
    }
    if (key === 'passengerFerry') {
      for (const routeKey of ['redHook', 'crownBay']) {
        const route = page[routeKey]
        if (!route) continue
        const meta = (route.meta || []).map(plainText)
        const phones = meta.filter((line) => /^telephone:/i.test(line)).flatMap((line) => line.match(/(?:\(?\d{3}\)?[\s.-]*)?\d{3}[\s.-]*\d{4}/g) || [])
        add('ferry-and-barges', key, sourceLabel, { title: route.title || (routeKey === 'redHook' ? 'Red Hook Ferry' : 'Crown Bay Ferry'), url: pageUrl, description: meta.filter((line) => !/^telephone:/i.test(line)).join(' · '), phones, image: page.hero?.image, location: route.routeLine || 'St. Thomas – St. John' }, routeKey)
      }
    }
    // Future dedicated structured lists are shared without guessing categories from prose.
    const dedicatedCategory = ({ weddings: 'weddings', scubaDiving: 'scuba-diving', information: 'information' })[key]
    if (dedicatedCategory) for (const item of page.directory?.entries || page.directory?.companies || []) add(dedicatedCategory, key, sourceLabel, item)
  }
  return [...new Map(entries.map((entry) => [entry.id, entry])).values()]
}

export function resolveLinksDirectory(sharedEntries = [], ownEntries = [], settings = {}) {
  const excluded = new Set(settings.excludedSharedIds || [])
  const order = new Map((settings.order || []).map((id, index) => [id, index]))
  const resolved = [...sharedEntries.filter((entry) => !excluded.has(entry.id)), ...ownEntries.filter((entry) => entry.published === true && (!entry.id.startsWith('imported-') || !sharedEntries.some((shared) => sameDirectoryBusiness(entry, shared))))]
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (order.get(a.entry.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.entry.id) ?? Number.MAX_SAFE_INTEGER) || a.index - b.index)
    .map(({ entry }) => {
      // Keep source/editor metadata out of the public projection.
      const { id, category, title, url = '', section = '', description = '', imageUrl = '', phones = [], email = '', location = '' } = entry
      return { id, category, title, url, section, description, imageUrl, phones, email, location }
    })
  return resolvePropertyLinkImages(resolved, sharedEntries)
}
import { sameDirectoryBusiness } from './linksBusinessIdentity.mjs'
