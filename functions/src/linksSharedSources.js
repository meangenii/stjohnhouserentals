const { listPublishedStructuredPageContent } = require('./siteContentRepository')
const { listPropertySummaries } = require('./propertyRepository')
const { listCharters } = require('./charterRepository')

const PUBLIC_API = 'https://st-john-house-rentals.web.app/api'
const SHARED_PAGE_KEYS = new Set(['stJohnCarRentals', 'localAttractions', 'propertyForSale', 'passengerFerry', 'carBargeInformation', 'weddings', 'scubaDiving', 'information'])

async function readPublishedApi(path) {
  const response = await fetch(`${PUBLIC_API}/${path}`, { signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw new Error(`Published shared source ${path}: HTTP ${response.status}`)
  return response.json()
}

async function readPublishedSharedSources() {
  const [inventory, propertyData, charterData] = await Promise.all([
    readPublishedApi('content/pages'), readPublishedApi('properties/summary'), readPublishedApi('charters'),
  ])
  const pages = await Promise.all((inventory.pages || []).filter((page) => SHARED_PAGE_KEYS.has(page.key)).map(async (page) => ({
    ...page,
    content: await readPublishedApi(`content/pages/${encodeURIComponent(page.key)}`),
  })))
  return { pages, properties: propertyData.properties || [], charters: charterData.charters || [] }
}

// Public repository readers do not seed, save, or alter source documents.
async function getSharedLinksCatalog() {
  let pages
  let properties
  let charters
  try {
    ;[pages, properties, charters] = await Promise.all([
      listPublishedStructuredPageContent(), listPropertySummaries(), listCharters(),
    ])
  } catch (error) {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw error
    ;({ pages, properties, charters } = await readPublishedSharedSources())
  }
  const { buildSharedLinksCatalog } = await import('./linksSharedCatalog.mjs')
  return buildSharedLinksCatalog({ pages, properties, charters })
}

module.exports = { getSharedLinksCatalog }
