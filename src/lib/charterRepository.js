import { deleteJson, getJson, postJson } from './api'
import { buildPhoneHref, formatPhoneNumber } from './contactLinks'
import { getRouteSlugVariants } from './routeSlug'
import { normalizeSiteHtml } from './normalizeSiteHtml'
import { isApiBackedSiteContentSource } from './siteContentRepository'

const liveCatalogUrl = '/liveCharterCatalog.json'
const MOCK_STORAGE_KEY = 'charterCatalog'
const charterDataSource = import.meta.env.VITE_CHARTER_DATA_SOURCE ?? 'firebase'

let localCharterCatalogPromise = null
let remoteCharterCatalogPromise = null
let mockCatalog = null

function cloneData(value) {
  return JSON.parse(JSON.stringify(value))
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function normalizeImageAsset(asset) {
  if (!asset?.url) {
    return null
  }

  return {
    url: String(asset.url).trim(),
    alt: String(asset.alt ?? '').trim(),
    title: String(asset.title ?? '').trim(),
    width: asset.width ?? null,
    height: asset.height ?? null,
    originalWidth: asset.originalWidth ?? null,
    originalHeight: asset.originalHeight ?? null,
  }
}

function normalizeExternalLinks(links) {
  return Array.isArray(links)
    ? links
        .map((link) => ({
          href: String(link?.href ?? '').trim(),
          label: String(link?.label ?? '').trim(),
          isMailto: Boolean(link?.isMailto),
          isPhone: Boolean(link?.isPhone),
          isInternal: Boolean(link?.isInternal),
        }))
        .filter((link) => link.href && link.label)
    : []
}

function normalizePublicationState(publication) {
  if (!publication || typeof publication !== 'object' || Array.isArray(publication)) {
    return null
  }

  return {
    hasUnpublishedChanges: publication.hasUnpublishedChanges === true,
    savedAt: publication.savedAt ?? null,
    savedBy: String(publication.savedBy ?? '').trim(),
    publishedAt: publication.publishedAt ?? null,
    publishedBy: String(publication.publishedBy ?? '').trim(),
  }
}

function normalizeCharterSortOrder(value) {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : 0
}

function createRouteSlugCandidate(value = '') {
  return String(value ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
}

function normalizeWebsiteHref(value) {
  const website = String(value ?? '').trim()

  if (!website) {
    return ''
  }

  if (/^(https?:)?\/\//i.test(website) || /^(mailto|tel):/i.test(website)) {
    return website
  }

  return `https://${website}`
}

function normalizeCharterRecord(record) {
  if (!record?.slug || !record?.name) {
    return null
  }

  const charter = {
    ...record,
    id: record.id ?? record.slug,
    slug: String(record.slug).trim(),
    path: String(record.path ?? `/charter-boat-rentals/${record.slug}`).trim(),
    name: String(record.name).trim(),
    active: record.active !== false,
    sortOrder: normalizeCharterSortOrder(record.sortOrder),
    shortDescription: String(record.shortDescription ?? '').trim(),
    phoneNumber: formatPhoneNumber(record.phoneNumber),
    email: String(record.email ?? '').trim(),
    website: normalizeWebsiteHref(record.website),
    heroImage: normalizeImageAsset(record.heroImage),
    pageTitle: String(record.pageTitle ?? '').trim(),
    contentHtml: String(record.contentHtml ?? '').trim(),
    externalLinks: normalizeExternalLinks(record.externalLinks),
    publication: normalizePublicationState(record.publication),
  }

  if (Object.prototype.hasOwnProperty.call(record, 'adminOriginalSlug')) {
    charter.adminOriginalSlug = String(record.adminOriginalSlug ?? record.slug).trim()
  }

  return charter
}

function buildCatalogFromPayload(payload) {
  const charters = Array.isArray(payload?.charters)
    ? payload.charters.map((charter) => normalizeCharterRecord(charter)).filter(Boolean)
    : []
  charters.sort((left, right) => left.sortOrder - right.sortOrder)
  const index = new Map()

  charters.forEach((charter) => {
    ;[charter.slug, charter.adminOriginalSlug].filter(Boolean).forEach((candidate) => {
      getRouteSlugVariants(candidate).forEach((variant) => {
        if (!index.has(variant)) {
          index.set(variant, charter)
        }
      })
    })
  })

  return { charters, index }
}

function fetchCatalog(url) {
  return fetch(url)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Charter catalog request failed with status ${response.status}`)
      }

      return response.json()
    })
    .then((payload) => buildCatalogFromPayload(payload))
}

function paragraphListToHtml(values) {
  return values
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .map((value) => `<p>${escapeHtml(value)}</p>`)
    .join('\n')
}

function buildCharterRecordFromAdminDraft(draft, originalSlug = '') {
  const name = String(draft?.name ?? '').trim()
  const slug = createRouteSlugCandidate(String(draft?.slug ?? '').trim() || name)

  if (!slug || !name) {
    throw new Error('Invalid charter data: name and slug are required.')
  }

  const contentHtml = String(draft?.contentHtml ?? '').trim()
  const contentParagraphs = Array.isArray(draft?.contentParagraphs)
    ? draft.contentParagraphs.map((paragraph) => String(paragraph).trim()).filter(Boolean)
    : []
  const email = String(draft?.email ?? '').trim()
  const website = normalizeWebsiteHref(draft?.website)
  const phoneNumber = formatPhoneNumber(draft?.phoneNumber)
  const externalLinks = []

  if (email) {
    externalLinks.push({
      href: `mailto:${email}`,
      label: email,
      isMailto: true,
      isPhone: false,
      isInternal: false,
    })
  }

  if (phoneNumber) {
    externalLinks.push({
      href: buildPhoneHref(phoneNumber),
      label: phoneNumber,
      isMailto: false,
      isPhone: true,
      isInternal: false,
    })
  }

  if (website) {
    externalLinks.push({
      href: website,
      label: website,
      isMailto: false,
      isPhone: false,
      isInternal: false,
    })
  }

  return normalizeCharterRecord({
    id: slug,
    slug,
    adminOriginalSlug: originalSlug || slug,
    path: `/charter-boat-rentals/${slug}`,
    name,
    active: draft?.active !== false,
    sortOrder: normalizeCharterSortOrder(draft?.sortOrder),
    shortDescription: String(draft?.shortDescription ?? '').trim(),
    phoneNumber,
    email,
    website,
    heroImage: normalizeImageAsset(draft?.heroImage),
    pageTitle: name,
    contentHtml: contentHtml || normalizeSiteHtml(paragraphListToHtml(contentParagraphs)),
    externalLinks,
  })
}

function invalidateCharterCaches() {
  remoteCharterCatalogPromise = null
}

async function loadLocalCatalog() {
  if (!localCharterCatalogPromise) {
    localCharterCatalogPromise = fetchCatalog(liveCatalogUrl).catch(() => buildCatalogFromPayload({ charters: [] }))
  }

  return localCharterCatalogPromise
}

async function loadRemoteCatalog() {
  if (!remoteCharterCatalogPromise) {
    remoteCharterCatalogPromise = getJson('/charters')
      .then((payload) => buildCatalogFromPayload(payload))
      .catch((error) => {
        remoteCharterCatalogPromise = null
        throw error
      })
  }

  return remoteCharterCatalogPromise
}

async function loadMockCatalog() {
  if (!mockCatalog) {
    const stored = localStorage.getItem(MOCK_STORAGE_KEY)

    if (stored) {
      try {
        mockCatalog = buildCatalogFromPayload(JSON.parse(stored))
      } catch {
        mockCatalog = null
      }
    }

    if (!mockCatalog) {
      mockCatalog = await loadLocalCatalog()
    }
  }

  return mockCatalog
}

async function loadCatalog() {
  if (isMockCharterData()) {
    return loadMockCatalog()
  }

  if (isFirebaseCharterData() || isApiCharterData()) {
    return loadRemoteCatalog()
  }

  return isApiBackedSiteContentSource() ? loadRemoteCatalog() : loadLocalCatalog()
}

async function loadAdminRemoteCatalog(options = {}) {
  return getJson('/admin/charters/catalog', options).then((payload) => buildCatalogFromPayload(payload))
}

export function getCharterDataSourceMode() {
  return charterDataSource
}

export function isMockCharterData() {
  return charterDataSource === 'mock'
}

export function isFirebaseCharterData() {
  return charterDataSource === 'firebase'
}

export function isApiCharterData() {
  return charterDataSource === 'api'
}

export function isCharterEditingEnabled() {
  return isMockCharterData() || isFirebaseCharterData()
}

export async function listCharters() {
  const catalog = await loadCatalog()
  return cloneData(catalog.charters.filter((charter) => charter.active !== false))
}

export async function listAllCharters(options = {}) {
  if ((isFirebaseCharterData() || isApiCharterData()) && options.authToken) {
    const catalog = await loadAdminRemoteCatalog(options)
    return cloneData(catalog.charters)
  }

  const catalog = await loadCatalog()
  return cloneData(catalog.charters)
}

export async function getCharterBySlug(slug, options = {}) {
  const includeAdminDrafts = Boolean(options.authToken)
  const catalog = includeAdminDrafts ? await loadAdminRemoteCatalog(options) : await loadCatalog()
  const charter = getRouteSlugVariants(slug)
    .map((variant) => catalog.index.get(variant))
    .find(Boolean)

  if (!charter || (!includeAdminDrafts && charter.active === false)) {
    return null
  }

  return cloneData(charter)
}

export async function saveAdminCharter(draft, originalSlug, options = {}) {
  if (isMockCharterData()) {
    const catalog = await loadMockCatalog()
    const normalized = buildCharterRecordFromAdminDraft(draft, originalSlug)
    const charters = [...catalog.charters]
    const existingIndex = originalSlug ? charters.findIndex((charter) => charter.slug === originalSlug) : -1
    const conflictingCharter = charters.find((charter) => charter.slug === normalized.slug && charter.slug !== originalSlug)

    if (conflictingCharter) {
      throw new Error(`A charter with slug "${normalized.slug}" already exists.`)
    }

    if (existingIndex >= 0) {
      charters[existingIndex] = normalized
    } else {
      charters.push(normalized)
    }

    localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify({ charters }))
    mockCatalog = buildCatalogFromPayload({ charters })

    return cloneData(normalized)
  }

  if (!isFirebaseCharterData()) {
    throw new Error('Charter editing is only available when VITE_CHARTER_DATA_SOURCE=mock or firebase.')
  }

  const payload = await postJson(
    '/admin/charters',
    { draft, originalSlug, expectedUpdatedAt: options.expectedUpdatedAt ?? null },
    options,
  )
  invalidateCharterCaches()

  return cloneData(normalizeCharterRecord(payload?.charter))
}

export async function publishAdminCharter(originalSlug, options = {}) {
  if (!isFirebaseCharterData()) {
    throw new Error('Charter publishing is only available when VITE_CHARTER_DATA_SOURCE=firebase.')
  }

  const payload = await postJson(
    '/admin/charters/publish',
    { originalSlug, expectedUpdatedAt: options.expectedUpdatedAt ?? null },
    options,
  )
  invalidateCharterCaches()

  return cloneData(normalizeCharterRecord(payload?.charter))
}

export async function deleteAdminCharter(originalSlug, options = {}) {
  if (isMockCharterData()) {
    const normalizedOriginalSlug = String(originalSlug ?? '').trim()
    const catalog = await loadMockCatalog()
    const charters = catalog.charters.filter((charter) => charter.slug !== normalizedOriginalSlug)

    localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify({ charters }))
    mockCatalog = buildCatalogFromPayload({ charters })
    invalidateCharterCaches()
    return
  }

  if (!isFirebaseCharterData()) {
    throw new Error('Charter deletion is only available when VITE_CHARTER_DATA_SOURCE=mock or firebase.')
  }

  await deleteJson(`/admin/charters/${encodeURIComponent(String(originalSlug ?? '').trim())}`, {
    ...options,
    body: { expectedUpdatedAt: options.expectedUpdatedAt ?? null },
  })
  invalidateCharterCaches()
}

export async function resetAdminCharters(options = {}) {
  if (isMockCharterData()) {
    localStorage.removeItem(MOCK_STORAGE_KEY)
    mockCatalog = null
    localCharterCatalogPromise = null
    return
  }

  if (!isFirebaseCharterData()) {
    return
  }

  await deleteJson('/admin/charters/overrides', options)
  invalidateCharterCaches()
}
