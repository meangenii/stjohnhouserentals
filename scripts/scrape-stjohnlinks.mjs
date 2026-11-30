import * as cheerio from 'cheerio'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { buildSharedLinksCatalog } from '../functions/src/linksSharedCatalog.mjs'
import { directoryNameKey as nameKey, directoryUrlKey as urlKey, sameDirectoryBusiness as sameBusiness } from '../functions/src/linksBusinessIdentity.mjs'
export { sameBusiness }

const origin = 'https://stjohnlinks.com'
const rentalApi = 'https://st-john-house-rentals.web.app/api'
const pages = [
  ['weddings', 'weddings'], ['scuba-diving', 'scuba-diving'], ['information', 'information'],
  ['charter-boats', 'charter-boats'], ['dining-st-john', 'dining-st-john'],
  ['car-rentals', 'car-rentals'], ['ferry-and-barges', 'ferry-and-barges'],
]
const write = process.argv.includes('--write')
const check = process.argv.includes('--check-links')
const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim()
const phonesIn = (text) => [...new Set((text.match(/(?:1[\s.-])?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/g) || []).map(clean))]
function urlValue(value, base = origin) {
  try {
    const url = new URL(value, base)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[)/i.test(url.hostname) || /\.(local|internal)$/i.test(url.hostname)) return ''
    url.hash = ''
    return url.href
  } catch { return '' }
}

async function readJson(path) {
  const response = await fetch(`${rentalApi}/${path}`, { signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw new Error(`Shared source ${path}: HTTP ${response.status}`)
  return response.json()
}

async function sharedCatalog() {
  const [inventory, properties, charters] = await Promise.all([readJson('content/pages'), readJson('properties/summary'), readJson('charters')])
  const keys = new Set(['stJohnCarRentals', 'localAttractions', 'propertyForSale', 'passengerFerry', 'carBargeInformation', 'aboutUs', 'links', 'stJohnBook', 'art', 'jewelry', 'weddings', 'scubaDiving', 'information'])
  const content = await Promise.all(inventory.pages.filter((page) => keys.has(page.key)).map(async (page) => ({ ...page, content: await readJson(`content/pages/${page.key}`) })))
  return buildSharedLinksCatalog({ pages: content, properties: properties.properties, charters: charters.charters })
}

function labelFor(text, url, category, context) {
  const host = new URL(url).hostname
  if (host.includes('theislandhookbracelet')) return 'The Island Hook Bracelet'
  if (category === 'information' && host.includes('dhs.gov')) return url.includes('real-id') ? 'REAL ID — U.S. Department of Homeland Security' : 'Passport and travel information'
  if (host.includes('merchantscommercial')) return 'Merchants Commercial Bank'
  if (host.includes('stjohnbizcenter')) return 'St. John Business Center'
  if (host.includes('paradisemassagevi')) return 'Paradise Massage'
  if (host.includes('tacoboatstjohn')) return 'Ride to Lime Out Taco Boat'
  if (category === 'charter-boats' && host.includes('islandroots')) return 'Island Roots Charters'
  if (category === 'ferry-and-barges' && host.includes('vinow')) return 'VI Now — Car Ferry Information'
  if (/^https?:|^www\./i.test(text)) return clean(context.split('\n')[0]) || text
  return text
}

function descriptionFor(category, text, context) {
  if (category === 'weddings') {
    if (/photograph|images|toes in/i.test(text)) return 'Wedding photography.'
    if (/florist|bouquet/i.test(text)) return 'Wedding flowers.'
    if (/bracelet|gifts/i.test(text)) return 'Wedding party gifts.'
    if (/music/i.test(text)) return 'Wedding music.'
    if (/chateau|villa|estate/i.test(text)) return 'Wedding accommodation.'
    if (/massage/i.test(text)) return 'Massage services.'
    if (/chef|cater|tai|tart/i.test(text)) return 'Wedding catering and cakes.'
    return 'Wedding services.'
  }
  if (category === 'scuba-diving') return 'Scuba diving operator.'
  if (category === 'charter-boats') return /lime out|taco/i.test(text) ? 'Boat trips to Lime Out.' : 'Boat charters.'
  if (category === 'car-rentals') return 'Car rental.'
  if (category === 'ferry-and-barges') return 'Ferry and barge information.'
  if (category === 'dining-st-john') return clean(context.replace(text, '').replace(/(?:1[\s.-])?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/g, '').replace(/^[\s–—-]+|[\s–—-]+$/g, '')).slice(0, 180)
  if (/church|baptist|moravian|witness|bahai|anglican|methodist|fellowship|science society|adventist/i.test(text)) return 'Place of worship.'
  if (/bank/i.test(text)) return 'Banking services.'
  if (/connections|business center/i.test(text)) return 'Postal and business services.'
  if (/passport|real id/i.test(text)) return 'Travel information.'
  return 'Island information and services.'
}

function informationSectionLabel(value) {
  const text = clean(value)
  if (/^Information\s*[–—-]\s*Important Phone Numbers$/i.test(text)) return 'Important Phone Numbers'
  if (/^Medical Services$/i.test(text)) return 'Medical Services'
  if (/^Pharmacy(?:-|\b)/i.test(text)) return 'Pharmacy'
  if (/^(?:What You Need to Know|Passport and Visa Information)$/i.test(text)) return 'Travel Information'
  if (/^Information on Places of Worship$/i.test(text)) return 'Places of Worship'
  if (/^Banking$/i.test(text)) return 'Banking'
  if (/^Information on Postal Services on St John VI$/i.test(text)) return 'Postal Services'
  return ''
}

function informationSectionForBlock($, block) {
  for (const element of [block.get(0), ...block.prevAll('p,h1,h2,h3,h4,h5,h6').toArray()]) {
    const section = informationSectionLabel($(element).text())
    if (section) return section
  }
  return 'Island Resources'
}

export function extractPage(html, slug, category) {
  const $ = cheerio.load(html)
  const main = $('.entry-content').first()
  if (!main.length) throw new Error(`Missing entry-content on ${slug}`)
  main.find('script,style,iframe,form,nav').remove()
  main.find('br').replaceWith('\n')
  const documentOrder = main.find('*').toArray()
  const records = []
  const ignored = []
  main.find('a[href]').each((_, anchor) => {
    const element = $(anchor)
    const text = clean(element.text())
    const href = element.attr('href')
    if (!text || /^(tel|mailto):/i.test(href || '')) return
    const url = urlValue(href)
    if (!url) return
    const host = new URL(url).hostname.replace(/^www\./, '')
    const reason = /855dolor55|maritimeinjurycenter|web\.archive|youtube|youtu\.be/.test(host) ? 'Unrelated sponsor, archive, or video' : (host === 'stjohnlinks.com' || host === 'stjohnhouserentals.com') && !/\/\d+bedrooms\/|\/rental-properties\//.test(new URL(url).pathname) ? 'Existing category or sister-site navigation' : ''
    if (reason) { ignored.push({ text, url, reason }); return }
    const block = element.closest('p,li,td,h1,h2,h3,h4,h5,h6,div')
    const lines = block.text().split('\n').map(clean).filter(Boolean)
    const line = lines.find((value) => value.includes(text)) || text
    const title = labelFor(text, url, category, lines.join('\n')).slice(0, 120)
    if (!title || /^https?:|^www\./i.test(title)) return
    const record = {
      id: `imported-${category}-${createHash('sha256').update(`${category}:${urlKey(url)}`).digest('hex').slice(0, 16)}`,
      title, category, url, description: descriptionFor(category, title, line), imageUrl: '',
      phones: phonesIn(category === 'information' ? lines.join(' ') : line), email: '', location: '',
      published: true,
    }
    if (category === 'information') record.section = informationSectionForBlock($, block)
    if (category === 'dining-st-john') {
      const region = documentOrder.slice(0, documentOrder.indexOf(anchor)).reverse().find((element) => /^h[1-6]$/.test(element.tagName) && /CRUZ BAY|CORAL BAY/i.test($(element).text()))
      if (region) record.location = /CORAL BAY/i.test($(region).text()) ? 'Coral Bay' : 'Cruz Bay'
    }
    if (category === 'car-rentals' && /st thomas|airport/i.test(lines.join(' '))) record.location = 'St. Thomas'
    const existing = records.find((item) => sameBusiness(item, record))
    if (existing) { existing.phones = [...new Set([...existing.phones, ...record.phones])]; return }
    records.push(record)
  })
  // Preserve directory contacts that the old page lists without a website.
  const phoneOnly = category === 'car-rentals' ? [['Dependable Car Rental', /^Dependable Car Rental/i]]
    : category === 'information' ? [['First Bank', /^First Bank\b/i]]
      : category === 'ferry-and-barges' ? [["Global Marine's Tug Life", /^GLOBAL MARINE[’']S TUG LIFE$/i]] : []
  for (const [title, pattern] of phoneOnly) {
    const block = main.children().toArray().find((element) => pattern.test(clean($(element).text())))
    if (!block) continue
    const context = category === 'ferry-and-barges' ? $(block).next().text() : $(block).text()
    const phones = phonesIn(context)
    if (!phones.length) continue
    records.push({ id: `imported-${category}-${createHash('sha256').update(`${category}:${nameKey(title)}`).digest('hex').slice(0, 16)}`, title, category, url: '', ...(category === 'information' ? { section: title === 'First Bank' ? 'Banking' : 'Island Resources' } : {}), description: descriptionFor(category, title, context), imageUrl: '', phones, email: '', location: category === 'car-rentals' ? 'St. Thomas' : '', published: true })
  }
  if (category === 'information') {
    const informationTextKey = nameKey(main.text())
    const addInformation = (title, section, phones = [], description = '', location = '', sourceText = title) => {
      if (!informationTextKey.includes(nameKey(sourceText))) return
      if (records.some((entry) => nameKey(entry.title) === nameKey(title))) return
      records.push({
        id: `imported-${category}-${createHash('sha256').update(`${category}:${nameKey(title)}`).digest('hex').slice(0, 16)}`,
        title, category, section, url: '', description, imageUrl: '', phones, email: '', location, published: true,
      })
    }
    for (const [title, phone] of [
      ['Alcoholics Anonymous', '(340) 776-5283'], ['Clinic', '(340) 776-6400'], ['Emergency', '911'],
      ['Correct Time', '929'], ['Directory Assistance', '913'], ['National Park Service', '(340) 776-6201'],
      ["VI Dept. Tourism's Visitors Bureau", '(800) 372-8784'], ['Tourist Info. St. John', '(340) 776-6450'], ['Dial-A-Ride', '(340) 776-1277'],
    ]) addInformation(title, 'Important Phone Numbers', [phone], 'Important phone number.')
    addInformation('Medical Emergency', 'Medical Services', ['911'], 'Emergency services.', '', 'Medical Services Emergency')
    addInformation('Cruz Bay Family Practice', 'Medical Services', ['(340) 776-6789'], 'Medical services.')
    addInformation('Morris F. DeCastro Clinic', 'Medical Services', [], 'Medical services.')
    addInformation('Myrah Keating Smith Community Health Center', 'Medical Services', ['(340) 693-8900'], '24-hour emergency and outpatient medical facility; appointments and walk-ins accepted.', 'Cruz Bay, next to the park')
    addInformation('Hospital, St. Thomas', 'Medical Services', ['(340) 776-8311'], '160 beds, decompression chamber, and 24-hour emergency service.', 'St. Thomas')
    addInformation('Chelsea Drugstore', 'Pharmacy', ['(340) 778-4888'], 'Full-service pharmacy.', 'The Marketplace, Cruz Bay')
    addInformation('U.S. Immigration and Naturalization Service', 'Travel Information', ['(340) 774-4279'], 'Passport and immigration information.')
    addInformation('US Post Office', 'Postal Services', [], 'Monday to Friday: 9:00–12:00 and 7:30 AM–4:30 PM.')
  }
  return { records, ignored }
}

async function checkUrl(value) {
  let url = value
  try {
    for (let redirect = 0; redirect < 6; redirect++) {
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; StJohnLinks directory migration)' } })
      if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
        const next = urlValue(response.headers.get('location'), url)
        if (!next) return { status: 'unsafe-redirect', finalUrl: url }
        url = next
        await response.body?.cancel()
        continue
      }
      await response.body?.cancel()
      return { status: response.status, finalUrl: url }
    }
    return { status: 'redirect-loop', finalUrl: url }
  } catch { return { status: 'unreachable', finalUrl: url } }
}

async function main() {
  const shared = await sharedCatalog()
  const all = [], ignored = [], sources = []
  for (const [slug, category] of pages) {
    const url = `${origin}/${slug}/`
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) })
    if (!response.ok) throw new Error(`Scrape ${url}: HTTP ${response.status}`)
    const extracted = extractPage(await response.text(), slug, category)
    sources.push({ url, category, candidates: extracted.records.length })
    all.push(...extracted.records.map((entry) => ({ entry, sourceUrl: url })))
    ignored.push(...extracted.ignored.map((entry) => ({ ...entry, sourceUrl: url })))
    console.log(`Read ${slug}: ${extracted.records.length} directory candidates`)
  }
  const duplicates = [], additions = []
  for (const candidate of all) {
    if (candidate.entry.title === 'Low Key Watersports') {
      candidate.originalUrl = candidate.entry.url
      candidate.entry.url = 'https://divelowkey.com/'
    }
    if (candidate.entry.category === 'weddings' && /stjohnhouserentals\.com/.test(candidate.entry.url)) {
      const property = shared.find((entry) => entry.category === 'vacation-rentals' && nameKey(entry.title) === nameKey(candidate.entry.title))
      if (property) { candidate.originalUrl = candidate.entry.url; candidate.entry.url = property.url }
    }
    const match = shared.find((entry) => sameBusiness(entry, candidate.entry))
    if (match) duplicates.push({ title: candidate.entry.title, category: candidate.entry.category, reason: 'Already represented by shared content', sourceUrl: candidate.sourceUrl })
    else if (!additions.some((item) => sameBusiness(item.entry, candidate.entry))) additions.push(candidate)
  }
  const audit = []
  // A few legacy links point at unrelated countries; retain them as drafts for review.
  const mismatchedHosts = ['stursula.ch', 'antiguanice.com', 'olmc1.org']
  const identityReviewHosts = ['stjohnmbc.org']
  for (let offset = 0; offset < additions.length; offset += 5) {
    await Promise.all(additions.slice(offset, offset + 5).map(async (item) => {
      const result = check && item.entry.url ? await checkUrl(item.entry.url) : { status: item.entry.url ? 'not-checked' : 'phone-only', finalUrl: item.entry.url }
      const mismatch = result.finalUrl && mismatchedHosts.some((host) => new URL(result.finalUrl).hostname.endsWith(host))
      const identityReview = result.finalUrl && identityReviewHosts.some((host) => new URL(result.finalUrl).hostname.endsWith(host))
      const retainWithoutBadUrl = item.entry.category === 'information' && item.entry.section === 'Places of Worship' && (mismatch || identityReview)
      if (retainWithoutBadUrl) {
        item.originalUrl ||= item.entry.url
        item.entry.url = ''
      }
      const review = !retainWithoutBadUrl && (mismatch || identityReview || result.status === 'unsafe-redirect' || result.status === 'redirect-loop' || result.status === 'unreachable' || [404, 410].includes(result.status))
      if (review) item.entry.published = false
      audit.push({ id: item.entry.id, title: item.entry.title, category: item.entry.category, sourceUrl: item.sourceUrl, url: item.entry.url, ...(item.originalUrl ? { originalUrl: item.originalUrl } : {}), ...result, reviewRequired: Boolean(review), ...(retainWithoutBadUrl ? { reason: 'Unrelated legacy destination removed; local phone listing retained' } : mismatch ? { reason: 'Destination appears unrelated to St. John' } : identityReview ? { reason: 'Confirm the destination belongs to the local St. John organization' } : {}) })
    }))
    if (check) console.log(`Checked ${Math.min(offset + 5, additions.length)}/${additions.length} new links`)
  }
  const entries = additions.map(({ entry }) => entry)
  const summary = { scrapedAt: new Date().toISOString(), sourceOrigin: origin, sharedCount: shared.length, candidateCount: all.length, duplicateCount: duplicates.length, addedCount: entries.length, publishedCount: entries.filter((entry) => entry.published).length, draftCount: entries.filter((entry) => !entry.published).length, categories: Object.fromEntries(pages.map(([, category]) => [category, entries.filter((entry) => entry.category === category).map((entry) => ({ title: entry.title, published: entry.published }))])) }
  console.log(JSON.stringify(summary, null, 2))
  if (write) {
    const directory = fileURLToPath(new URL('../reference/stjohnlinks/2026-10-28/', import.meta.url))
    await mkdir(directory, { recursive: true })
    await writeFile(`${directory}/scrape-report.json`, `${JSON.stringify({ ...summary, sources, duplicates, ignored, audit }, null, 2)}\n`)
    await writeFile(fileURLToPath(new URL('../functions/src/linksImportedEntries.json', import.meta.url)), `${JSON.stringify({ scrapedAt: summary.scrapedAt, sourceOrigin: origin, entries, review: audit.filter((item) => item.reviewRequired).map(({ id, title, sourceUrl, status, reason }) => ({ id, title, sourceUrl, status, reason: reason || 'Original destination needs review' })) }, null, 2)}\n`)
    console.log('Saved initial Links-only entries and provenance report. No Firestore writes or deployment performed.')
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === resolve(process.argv[1]).toLowerCase()) {
  main().catch((error) => { console.error(error.message, error.cause?.code || ''); process.exitCode = 1 })
}
