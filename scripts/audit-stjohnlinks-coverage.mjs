import * as cheerio from 'cheerio'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { buildSharedLinksCatalog, resolveLinksDirectory } from '../functions/src/linksSharedCatalog.mjs'
import { directoryUrlKey, sameDirectoryBusiness } from '../functions/src/linksBusinessIdentity.mjs'

const origin = 'https://stjohnlinks.com'
const api = 'https://st-john-house-rentals.web.app/api'
const sources = [['', 'information'], ['weddings', 'weddings'], ['scuba-diving', 'scuba-diving'], ['information', 'information'], ['charter-boats', 'charter-boats'], ['dining-st-john', 'dining-st-john'], ['car-rentals', 'car-rentals'], ['ferry-and-barges', 'ferry-and-barges'], ['shelley-gorny-schoenherr', 'information']]
const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim()
const navigation = new Set(['/', '/charter-boats', '/weddings', '/information', '/car-rentals', '/dining-st-john', '/ferry-and-barges', '/scuba-diving', '/privacy-policy', '/disclaimer'])
const media = /\.(?:jpe?g|png|gif|webp|avif|svg|pdf|mp4)(?:$|\?)/i
function absolute(value, base) {
  try { const url = new URL(value, base); return /^https?:$/.test(url.protocol) ? url.href : '' } catch { return '' }
}

export function inventoryPage(html, sourceUrl, category) {
  const $ = cheerio.load(html)
  const main = $('.entry-content').first()
  if (!main.length) throw new Error(`No article content at ${sourceUrl}`)
  main.find('br').replaceWith('\n')
  const links = []
  const excluded = []
  const contacts = []
  main.find('a[href]').each((_, anchor) => {
    const element = $(anchor)
    const href = element.attr('href')
    const title = clean(element.text()) || clean(element.find('img').attr('alt'))
    if (/^(tel:|mailto:)/i.test(href)) { contacts.push({ title, href }); return }
    const url = absolute(href, sourceUrl)
    if (!url) return
    const parsed = new URL(url)
    const host = parsed.hostname.replace(/^www\./, '')
    const path = parsed.pathname.replace(/^\/index\.php(?=\/)/, '').replace(/\/$/, '') || '/'
    let reason = ''
    if (media.test(url) || /\/wp-content\/uploads\//.test(path)) reason = 'Media asset'
    else if (host === 'stjohnlinks.com' && navigation.has(path)) reason = 'Category/legal navigation'
    else if (host === 'stjohnhouserentals.com' && !/\/rental-properties\/|\/\d+bedrooms\//.test(path)) reason = 'Sister-site navigation (already shared)'
    else if (/855dolor55|maritimeinjurycenter/.test(host)) reason = 'Legal sponsor/advertisement'
    else if (/web\.archive|youtube|youtu\.be/.test(host)) reason = 'Archive/video embed'
    if (reason) { excluded.push({ title, url, reason }); return }
    const line = element.closest('p,li,td,h1,h2,h3,h4,h5,h6,div').text().split('\n').map(clean).find((value) => title && value.includes(title)) || ''
    const phones = line.match(/(?:1[\s.-])?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/g) || []
    links.push({ title: title || host, url, category, sourceUrl, imageOnly: !clean(element.text()), ...(phones.length ? { phones } : {}) })
  })
  // Audit bare URLs independently; the original scraper only considered anchors.
  const clone = main.clone()
  clone.find('script,style').remove()
  for (const match of clone.text().matchAll(/https?:\/\/[^\s<>"']+/g)) {
    const url = absolute(match[0].replace(/[),.;]+$/, ''), sourceUrl)
    if (url && !links.some((entry) => directoryUrlKey(entry.url) === directoryUrlKey(url)) && !excluded.some((entry) => directoryUrlKey(entry.url) === directoryUrlKey(url))) links.push({ title: new URL(url).hostname, url, category, sourceUrl, bareUrl: true })
  }
  return { links: [...new Map(links.map((link) => [directoryUrlKey(link.url), link])).values()], excluded, contacts }
}

async function json(path) {
  const response = await fetch(`${api}/${path}`, { signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  return response.json()
}

async function main() {
  const [initial, previous, index, properties, charters] = await Promise.all([
    readFile(new URL('../functions/src/linksImportedEntries.json', import.meta.url), 'utf8').then(JSON.parse),
    readFile(new URL('../reference/stjohnlinks/2026-10-28/scrape-report.json', import.meta.url), 'utf8').then(JSON.parse),
    json('content/pages'), json('properties/summary'), json('charters'),
  ])
  const pageKeys = new Set(['stJohnCarRentals', 'localAttractions', 'propertyForSale', 'passengerFerry', 'carBargeInformation', 'aboutUs', 'links', 'stJohnBook', 'art', 'jewelry', 'weddings', 'scubaDiving', 'information'])
  const pages = await Promise.all(index.pages.filter((page) => pageKeys.has(page.key)).map(async (page) => ({ ...page, content: await json(`content/pages/${page.key}`) })))
  const shared = buildSharedLinksCatalog({ pages, properties: properties.properties, charters: charters.charters })
  const active = resolveLinksDirectory(shared, initial.entries)
  const all = [...shared, ...initial.entries]
  const corrections = new Map(previous.audit.filter((item) => item.originalUrl).map((item) => [directoryUrlKey(item.originalUrl), directoryUrlKey(item.url)]))
  const records = [], excluded = [], contactCoverage = [], pageSummaries = [], internalPages = new Set()
  for (const [slug, category] of sources) {
    const sourceUrl = `${origin}/${slug ? `${slug}/` : ''}`
    const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(20000) })
    if (!response.ok) throw new Error(`${sourceUrl}: ${response.status}`)
    const html = await response.text()
    const inventory = inventoryPage(html, sourceUrl, category)
    const $ = cheerio.load(html)
    $('a[href]').each((_, element) => {
      const value = absolute($(element).attr('href'), sourceUrl)
      if (value && new URL(value).hostname.replace(/^www\./, '') === 'stjohnlinks.com' && !media.test(value) && !/wp-content|wp-json|feed|wp-admin/.test(value)) internalPages.add(new URL(value).pathname)
    })
    const counts = {}
    for (const link of inventory.links) {
      const key = corrections.get(directoryUrlKey(link.url)) || directoryUrlKey(link.url)
      const sameCategory = all.filter((entry) => entry.category === category)
      const exact = sameCategory.find((entry) => entry.url && directoryUrlKey(entry.url) === key)
      const published = active.some((entry) => entry.category === category && entry.url && directoryUrlKey(entry.url) === key)
      const sameRecord = sameCategory.find((entry) => sameDirectoryBusiness(entry, link))
      const otherCategory = all.filter((entry) => entry.category !== category && entry.url && directoryUrlKey(entry.url) === key)
      const status = published ? 'covered' : exact ? 'held-for-review' : sameRecord && !sameRecord.url ? 'shared-record-missing-website' : otherCategory.length ? 'other-category-only' : sameRecord ? 'same-business-different-link' : 'missing'
      counts[status] = (counts[status] || 0) + 1
      records.push({ ...link, status, ...(otherCategory.length ? { foundCategories: [...new Set(otherCategory.map((entry) => entry.category))] } : {}) })
    }
    for (const contact of inventory.contacts) {
      const email = /^mailto:/i.test(contact.href) ? contact.href.slice(7).split('?')[0].toLowerCase() : ''
      const phone = /^tel:/i.test(contact.href) ? contact.href.slice(4).replace(/\D/g, '') : ''
      const visiblePhone = phone ? contact.title.replace(/\D/g, '') : ''
      const matches = (entry) => entry.category === category && (email ? entry.email?.toLowerCase() === email : (entry.phones || []).some((value) => {
        const digits = value.replace(/\D/g, '')
        return phone.length >= 7 && digits.length >= 7 && digits.slice(-10).endsWith(phone.slice(-10))
      }))
      const conflict = visiblePhone.length >= 7 && phone.slice(-10) !== visiblePhone.slice(-10)
      contactCoverage.push({ ...contact, category, sourceUrl, status: conflict ? 'source-phone-conflict' : active.some(matches) ? 'covered' : all.some(matches) ? 'held-for-review' : 'not-represented-or-source-differs' })
    }
    excluded.push(...inventory.excluded.map((entry) => ({ ...entry, sourceUrl })))
    pageSummaries.push({ sourceUrl, category, directoryDestinations: inventory.links.length, contactAnchors: inventory.contacts.length, counts })
    console.log(`Audited ${slug || 'home'}: ${JSON.stringify(counts)}`)
  }
  const crossPromotions = initial.entries.filter((entry) => entry.category === 'dining-st-john' && /tacoboatstjohn\.com/.test(entry.url)).map((entry) => ({ title: entry.title, currentCategory: entry.category, suggestedCategory: 'charter-boats', reason: 'Boat transportation advertisement on the dining page; already shared as a charter.' }))
  const uniqueContacts = [...new Map(contactCoverage.map((contact) => [`${contact.category}:${contact.href.toLowerCase()}`, contact])).values()]
  const result = { auditedAt: new Date().toISOString(), mode: 'read-only', importedRecords: initial.entries.length, publicImportedRecords: initial.entries.filter((entry) => entry.published).length, reviewRecords: initial.review.length, pageSummaries, internalPages: [...internalPages].sort(), issues: records.filter((record) => !['covered', 'held-for-review'].includes(record.status)), heldForReview: records.filter((record) => record.status === 'held-for-review'), coveredCount: records.filter((record) => record.status === 'covered').length, contactCoverage: uniqueContacts, crossPromotions, excluded }
  const output = fileURLToPath(new URL('../reference/stjohnlinks/2026-10-28/coverage-audit.json', import.meta.url))
  await writeFile(output, `${JSON.stringify(result, null, 2)}\n`)
  console.log(JSON.stringify({ covered: result.coveredCount, held: result.heldForReview.length, issues: result.issues.length, contactIssues: uniqueContacts.filter((contact) => !['covered', 'held-for-review'].includes(contact.status)).length, categoryCorrections: crossPromotions, internalPages: result.internalPages, issuesByStatus: Object.fromEntries([...new Set(result.issues.map((item) => item.status))].map((status) => [status, result.issues.filter((item) => item.status === status).length])) }, null, 2))
  console.log('Saved audit report only. No directory records, publication flags, exclusions, order, or live data were changed.')
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === resolve(process.argv[1]).toLowerCase()) main().catch((error) => { console.error(error.message); process.exitCode = 1 })
