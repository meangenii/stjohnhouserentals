const { HttpError, getDb, getServerTimestamp, isFirestoreUnavailableError } = require('./firebaseAdmin')
const { invoiceNumberPrefix: INVOICE_NUMBER_PREFIX } = require('../shared/invoiceBranding.json')

const INVOICE_COLLECTION = 'cmsClientInvoices'
const INVOICE_COUNTER_COLLECTION = 'cmsClientInvoiceCounters'
const INVOICE_STATUSES = new Set(['draft', 'sent', 'paid', 'overdue', 'void'])
const ANALYTICS_STATUSES = new Set(['ready', 'unconfigured', 'unavailable'])
const ENGAGEMENT_METRIC_KEYS = [
  'siteLikes',
  'facebookLikes',
  'facebookShareClicks',
  'pinterestShareClicks',
  'twitterShareClicks',
  'whatsappShareClicks',
  'emailShareClicks',
  'nativeShareClicks',
]
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
// Accepts both the legacy generic prefix and the configured one, so invoice numbers
// issued before a rebrand/tenant change are still recognized.
const INVOICE_NUMBER_PATTERN = new RegExp(`^(?:GENCMS|${INVOICE_NUMBER_PREFIX})-(\\d{4})-(\\d{3,})$`)

function normalizeTimestampValue(value) {
  if (!value) {
    return ''
  }

  if (typeof value === 'string') {
    return value.trim()
  }

  if (typeof value?.toDate === 'function') {
    const date = value.toDate()
    return Number.isNaN(date.getTime()) ? '' : date.toISOString()
  }

  if (typeof value?.seconds === 'number') {
    return new Date(value.seconds * 1000).toISOString()
  }

  if (typeof value?._seconds === 'number') {
    return new Date(value._seconds * 1000).toISOString()
  }

  return ''
}

function normalizeField(value, { label, maxLength, required = false } = {}) {
  const normalized = String(value ?? '').trim().replace(/\s+/g, ' ')

  if (required && !normalized) {
    throw new HttpError(400, `${label} is required.`)
  }

  if (normalized.length > maxLength) {
    throw new HttpError(400, `${label} must be ${maxLength} characters or fewer.`)
  }

  return normalized
}

function normalizeDateOnlyValue(value, { label, required = false, strict = true } = {}) {
  const normalized = String(value ?? '').trim().slice(0, 10)

  if (!normalized) {
    if (required && strict) {
      throw new HttpError(400, `${label} is required.`)
    }

    return ''
  }

  if (!DATE_ONLY_PATTERN.test(normalized)) {
    if (strict) {
      throw new HttpError(400, `${label} must be a valid date (YYYY-MM-DD).`)
    }

    return ''
  }

  const [year, month, day] = normalized.split('-').map((part) => Number(part))
  const parsedDate = new Date(Date.UTC(year, month - 1, day))
  const isValidCalendarDate =
    parsedDate.getUTCFullYear() === year && parsedDate.getUTCMonth() === month - 1 && parsedDate.getUTCDate() === day

  if (!isValidCalendarDate) {
    if (strict) {
      throw new HttpError(400, `${label} must be a valid date (YYYY-MM-DD).`)
    }

    return ''
  }

  return normalized
}

function parseLineItemAmount(rawAmount) {
  const trimmed = String(rawAmount ?? '').trim()

  if (!trimmed) {
    return 0
  }

  const cleaned = trimmed.replace(/[$,\s]/g, '')

  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    throw new HttpError(400, 'Line item amount must be a valid number.')
  }

  return Number(cleaned)
}

function normalizeLineItems(value) {
  const items = Array.isArray(value) ? value : []
  const normalized = items
    .map((item) => ({
      description: normalizeField(item?.description, { label: 'Line item description', maxLength: 200 }),
      amount: normalizeField(item?.amount, { label: 'Line item amount', maxLength: 20 }),
    }))
    .filter((item) => item.description || item.amount)

  if (normalized.length === 0) {
    throw new HttpError(400, 'At least one invoice line item is required.')
  }

  normalized.forEach((item) => {
    if (!item.amount) {
      throw new HttpError(400, `"${item.description || 'This line item'}" needs an amount before the invoice can be saved.`)
    }

    parseLineItemAmount(item.amount)
  })

  return normalized
}

function normalizeMetricValue(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function normalizeAnalyticsDataAvailability(value = {}) {
  if (!value || typeof value !== 'object') {
    return null
  }

  const status = ['full', 'partial', 'none'].includes(value.status) ? value.status : ''

  return {
    status,
    hasData: value.hasData === true,
    requestedStartDate: normalizeDateOnlyValue(value.requestedStartDate, { label: 'Analytics requested start date', strict: false }),
    requestedEndDate: normalizeDateOnlyValue(value.requestedEndDate, { label: 'Analytics requested end date', strict: false }),
    dataStartDate: normalizeDateOnlyValue(value.dataStartDate, { label: 'Analytics data start date', strict: false }),
    dataEndDate: normalizeDateOnlyValue(value.dataEndDate, { label: 'Analytics data end date', strict: false }),
    message: String(value.message ?? '').trim(),
  }
}

function normalizeAnalyticsDailyRows(value) {
  return (Array.isArray(value) ? value : [])
    .map((row) => ({
      date: normalizeDateOnlyValue(row?.date, { label: 'Analytics daily date', strict: false }),
      views: normalizeMetricValue(row?.views),
      activeUsers: normalizeMetricValue(row?.activeUsers),
    }))
    .filter((row) => row.date)
    .slice(0, 400)
}

function normalizeMarketingStat(value) {
  return normalizeField(value || 'N/A', { label: 'Marketing statistic', maxLength: 40 }) || 'N/A'
}

function normalizePlatformMarketingReport(report = {}) {
  if (!report || typeof report !== 'object') {
    return null
  }

  return {
    postCount: normalizeMetricValue(report.postCount),
    views: normalizeMarketingStat(report.views),
    viewers: normalizeMarketingStat(report.viewers),
    clicks: normalizeMarketingStat(report.clicks),
    likes: normalizeMarketingStat(report.likes),
    comments: normalizeMarketingStat(report.comments),
    shares: normalizeMarketingStat(report.shares),
  }
}

function normalizeSocialMarketingReport(report = {}) {
  if (!report || typeof report !== 'object') {
    return null
  }

  const dateLabel = normalizeField(report.dateLabel ?? report.marketingDates ?? 'Marketing Dates TBD', {
    label: 'Marketing dates',
    maxLength: 120,
  }) || 'Marketing Dates TBD'

  return {
    dateLabel,
    views: normalizeMarketingStat(report.views),
    viewers: normalizeMarketingStat(report.viewers),
    clicks: normalizeMarketingStat(report.clicks),
    likes: normalizeMarketingStat(report.likes),
    comments: normalizeMarketingStat(report.comments),
    shares: normalizeMarketingStat(report.shares),
    facebook: normalizePlatformMarketingReport(report.facebook),
    instagram: normalizePlatformMarketingReport(report.instagram),
  }
}

function normalizeAnalyticsSnapshot(snapshot = {}) {
  const propertySlug = String(snapshot?.propertySlug ?? '').trim()

  if (!propertySlug) {
    return null
  }

  const report = snapshot?.report ?? snapshot
  const status = ANALYTICS_STATUSES.has(report?.status) ? report.status : 'unavailable'
  const metrics = report?.metrics ?? {}

  return {
    propertySlug,
    propertyName: String(snapshot?.propertyName ?? '').trim(),
    capturedAt: String(snapshot?.capturedAt ?? '').trim(),
    status,
    message: String(report?.message ?? '').trim(),
    dateRange: {
      startDate: String(report?.dateRange?.startDate ?? '').trim(),
      endDate: String(report?.dateRange?.endDate ?? '').trim(),
    },
    pagePaths: Array.isArray(report?.pagePaths)
      ? report.pagePaths.map((path) => String(path ?? '').trim()).filter(Boolean).slice(0, 10)
      : [],
    pageTitles: Array.isArray(report?.pageTitles)
      ? report.pageTitles.map((title) => String(title ?? '').trim()).filter(Boolean).slice(0, 10)
      : [],
    dataAvailability: normalizeAnalyticsDataAvailability(report?.dataAvailability),
    metrics: {
      views: normalizeMetricValue(metrics.views),
      activeUsers: normalizeMetricValue(metrics.activeUsers),
      sessions: normalizeMetricValue(metrics.sessions),
      engagementRate: normalizeMetricValue(metrics.engagementRate),
      averageSessionDuration: normalizeMetricValue(metrics.averageSessionDuration),
    },
    daily: normalizeAnalyticsDailyRows(report?.daily),
    sources: Array.isArray(report?.sources)
      ? report.sources.slice(0, 5).map((row) => ({
          sourceMedium: String(row?.sourceMedium ?? '').trim(),
          sessions: normalizeMetricValue(row?.sessions),
        }))
      : [],
  }
}

function normalizeAnalyticsSnapshots(value) {
  const snapshots = Array.isArray(value) ? value : value ? [value] : []
  return snapshots.map((snapshot) => normalizeAnalyticsSnapshot(snapshot)).filter(Boolean).slice(0, 20)
}

function normalizeEngagementSnapshot(snapshot = {}) {
  const propertySlug = String(snapshot?.propertySlug ?? '').trim()

  if (!propertySlug) {
    return null
  }

  const report = snapshot?.report ?? snapshot
  const counts = report?.counts ?? {}

  return {
    propertySlug,
    propertyName: String(snapshot?.propertyName ?? '').trim(),
    capturedAt: String(snapshot?.capturedAt ?? '').trim(),
    dateRange: {
      startDate: String(report?.dateRange?.startDate ?? '').trim(),
      endDate: String(report?.dateRange?.endDate ?? '').trim(),
    },
    requestedDateRange: {
      startDate: String(report?.requestedDateRange?.startDate ?? '').trim(),
      endDate: String(report?.requestedDateRange?.endDate ?? '').trim(),
    },
    trackingStartDate: String(report?.trackingStartDate ?? '').trim(),
    clamped: report?.clamped === true,
    counts: ENGAGEMENT_METRIC_KEYS.reduce((normalized, key) => {
      normalized[key] = normalizeMetricValue(counts[key])
      return normalized
    }, {}),
    totalEvents: normalizeMetricValue(report?.totalEvents),
  }
}

function normalizeEngagementSnapshots(value) {
  const snapshots = Array.isArray(value) ? value : value ? [value] : []
  return snapshots.map(normalizeEngagementSnapshot).filter(Boolean).slice(0, 20)
}

// Social posts an admin found (auto-matched or added by hand) for a property's billing
// period. Unlike analytics/engagement snapshots, these are hand-editable before saving -
// the admin may correct a wrong auto-match's numbers or delete/add an entry - so this
// stores whatever the admin approved rather than re-deriving it from a live API call.
function normalizeSocialPostEntry(entry = {}, fallbackPlatform = '') {
  const externalId = String(entry?.externalId ?? '').trim()

  if (!externalId) {
    return null
  }

  const normalizedPlatform = String(entry?.platform ?? '').trim().toLowerCase()
  const platform = ['facebook', 'instagram'].includes(normalizedPlatform)
    ? normalizedPlatform
    : fallbackPlatform || 'facebook'

  return {
    platform,
    externalId,
    message: normalizeField(entry.message, { label: 'Social post message', maxLength: 2200 }),
    permalinkUrl: String(entry.permalinkUrl ?? '').trim(),
    createdTime: String(entry.createdTime ?? '').trim(),
    mediaType: String(entry.mediaType ?? '').trim(),
    views: normalizeMetricValue(entry.views),
    viewers: normalizeMetricValue(entry.viewers),
    clicks: normalizeMetricValue(entry.clicks),
    likes: normalizeMetricValue(entry.likes),
    comments: normalizeMetricValue(entry.comments),
    shares: normalizeMetricValue(entry.shares),
  }
}

function normalizeSocialPostSnapshot(snapshot = {}, fallbackPlatform = '') {
  const propertySlug = String(snapshot?.propertySlug ?? '').trim()

  if (!propertySlug) {
    return null
  }

  const posts = Array.isArray(snapshot?.posts) ? snapshot.posts : []

  return {
    propertySlug,
    propertyName: String(snapshot?.propertyName ?? '').trim(),
    posts: posts.map((post) => normalizeSocialPostEntry(post, fallbackPlatform)).filter(Boolean).slice(0, 25),
  }
}

function normalizeFacebookPostSnapshot(snapshot = {}) {
  return normalizeSocialPostSnapshot(snapshot, 'facebook')
}

function normalizeFacebookPostSnapshots(value) {
  const snapshots = Array.isArray(value) ? value : value ? [value] : []
  return snapshots.map(normalizeFacebookPostSnapshot).filter(Boolean).slice(0, 20)
}

function normalizeSocialPostSnapshots(value) {
  const snapshots = Array.isArray(value) ? value : value ? [value] : []
  return snapshots.map((snapshot) => normalizeSocialPostSnapshot(snapshot)).filter(Boolean).slice(0, 20)
}

function computeAmountTotal(lineItems) {
  const total = lineItems.reduce((sum, item) => sum + parseLineItemAmount(item.amount), 0)
  return total.toFixed(2)
}

function normalizeInvoiceDraft(payload) {
  const clientId = normalizeField(payload?.clientId, { label: 'Client', maxLength: 200, required: true })
  const propertySlugs = Array.isArray(payload?.propertySlugs)
    ? Array.from(
        new Set(
          payload.propertySlugs
            .map((slug) => normalizeField(slug, { label: 'Property identifier', maxLength: 200 }))
            .filter(Boolean),
        ),
      )
    : []
  const lineItems = normalizeLineItems(payload?.lineItems)
  const issueDate = normalizeDateOnlyValue(payload?.issueDate, { label: 'Issue date', required: true })
  const dueDate = normalizeDateOnlyValue(payload?.dueDate, { label: 'Due date' })
  const serviceStartDate = normalizeDateOnlyValue(payload?.serviceStartDate, { label: 'Service start date' })
  const serviceEndDate = normalizeDateOnlyValue(payload?.serviceEndDate, { label: 'Service end date' })
  const analyticsStartDate = normalizeDateOnlyValue(payload?.analyticsStartDate, { label: 'Analytics start date' })
  const analyticsEndDate = normalizeDateOnlyValue(payload?.analyticsEndDate, { label: 'Analytics end date' })
  const notes = normalizeField(payload?.notes, { label: 'Notes', maxLength: 2000 })
  const analyticsSnapshots = normalizeAnalyticsSnapshots(payload?.analyticsSnapshots)
  const engagementSnapshots = normalizeEngagementSnapshots(payload?.engagementSnapshots)
  const facebookPostSnapshots = normalizeFacebookPostSnapshots(payload?.facebookPostSnapshots)
  const socialPostSnapshots = normalizeSocialPostSnapshots(payload?.socialPostSnapshots)
  const socialMarketingReport = normalizeSocialMarketingReport(payload?.socialMarketingReport)

  if (propertySlugs.length === 0) {
    throw new HttpError(400, 'Select at least one property for this invoice.')
  }

  if (propertySlugs.length > 20) {
    throw new HttpError(400, 'An invoice can include no more than 20 properties.')
  }

  // The PDF and admin preview pair each line item with a property by matching index
  // (propertySlugs[i] describes lineItems[i]) - with more than one property, the two
  // arrays must line up 1:1 or that pairing silently points at the wrong property.
  if (propertySlugs.length > 1 && lineItems.length !== propertySlugs.length) {
    throw new HttpError(400, 'A multi-property invoice needs exactly one line item per property, in the same order.')
  }

  if (Boolean(analyticsStartDate) !== Boolean(analyticsEndDate)) {
    throw new HttpError(400, 'Analytics start and end dates must both be provided.')
  }

  if (Boolean(serviceStartDate) !== Boolean(serviceEndDate)) {
    throw new HttpError(400, 'Service start and end dates must both be provided.')
  }

  if (serviceStartDate && serviceStartDate > serviceEndDate) {
    throw new HttpError(400, 'Service start date must be on or before the end date.')
  }

  if (analyticsStartDate && analyticsStartDate > analyticsEndDate) {
    throw new HttpError(400, 'Analytics start date must be on or before the end date.')
  }

  if (dueDate && dueDate < issueDate) {
    throw new HttpError(400, 'Due date must be on or after the issue date.')
  }

  return {
    clientId,
    propertySlugs,
    lineItems,
    issueDate,
    dueDate,
    serviceStartDate,
    serviceEndDate,
    analyticsStartDate,
    analyticsEndDate,
    analyticsSnapshots,
    engagementSnapshots,
    facebookPostSnapshots,
    socialPostSnapshots: socialPostSnapshots.length > 0 ? socialPostSnapshots : facebookPostSnapshots,
    socialMarketingReport,
    notes,
  }
}

function normalizeStoredInvoiceRecord(id, record = {}) {
  return {
    id: String(id ?? '').trim(),
    invoiceNumber: String(record.invoiceNumber ?? '').trim(),
    clientId: String(record.clientId ?? '').trim(),
    propertySlugs: Array.isArray(record.propertySlugs) ? record.propertySlugs.map((slug) => String(slug ?? '').trim()) : [],
    lineItems: Array.isArray(record.lineItems)
      ? record.lineItems.map((item) => ({ description: String(item?.description ?? ''), amount: String(item?.amount ?? '') }))
      : [],
    amountTotal: String(record.amountTotal ?? '').trim(),
    issueDate: String(record.issueDate ?? '').trim(),
    dueDate: String(record.dueDate ?? '').trim(),
    serviceStartDate: String(record.serviceStartDate ?? '').trim(),
    serviceEndDate: String(record.serviceEndDate ?? '').trim(),
    analyticsStartDate: String(record.analyticsStartDate ?? '').trim(),
    analyticsEndDate: String(record.analyticsEndDate ?? '').trim(),
    analyticsSnapshots: normalizeAnalyticsSnapshots(record.analyticsSnapshots ?? record.analyticsSnapshot),
    engagementSnapshots: normalizeEngagementSnapshots(record.engagementSnapshots ?? record.engagementSnapshot),
    facebookPostSnapshots: normalizeFacebookPostSnapshots(record.facebookPostSnapshots),
    socialPostSnapshots: normalizeSocialPostSnapshots(record.socialPostSnapshots).concat(
      record.socialPostSnapshots ? [] : normalizeFacebookPostSnapshots(record.facebookPostSnapshots),
    ),
    socialMarketingReport: normalizeSocialMarketingReport(record.socialMarketingReport),
    status: INVOICE_STATUSES.has(record.status) ? record.status : 'draft',
    notes: String(record.notes ?? '').trim(),
    createdAt: normalizeTimestampValue(record.createdAt),
    updatedAt: normalizeTimestampValue(record.updatedAt),
    createdBy: String(record.createdBy ?? '').trim(),
  }
}

// A one-time fallback for the first invoice created for a given year after this counter
// collection was introduced: seeds the counter from any pre-existing invoice numbers so it
// can't collide with invoices created before the counter existed. Reading through the
// transaction keeps this consistent with the counter document read/write below.
//
// Scoped to invoiceNumber range queries (one per recognized prefix) rather than a full
// collection scan, since this can re-run every year for as long as this fallback path
// stays reachable (whenever a new year counter doc does not exist yet). The sequence
// suffix is digits-only (see INVOICE_NUMBER_PATTERN), so ":" - the character right after
// "9" in ASCII - is a safe exclusive upper bound for a "starts with" range query.
async function findMaxExistingSequenceForYear(transaction, year) {
  const collection = getDb().collection(INVOICE_COLLECTION)
  const prefixes = Array.from(new Set([INVOICE_NUMBER_PREFIX, 'GENCMS']))
  const snapshots = await Promise.all(
    prefixes.map((prefix) => {
      const lowerBound = `${prefix}-${year}-`
      const upperBound = `${lowerBound}:`
      return transaction.get(collection.where('invoiceNumber', '>=', lowerBound).where('invoiceNumber', '<', upperBound))
    }),
  )

  return snapshots.reduce(
    (max, snapshot) =>
      snapshot.docs.reduce((innerMax, document) => {
        const match = INVOICE_NUMBER_PATTERN.exec(String(document.data()?.invoiceNumber ?? ''))

        if (!match || Number(match[1]) !== year) {
          return innerMax
        }

        return Math.max(innerMax, Number(match[2]))
      }, max),
    0,
  )
}

// Reserves the next invoice number for `year` atomically within the caller's transaction:
// concurrent invoice creations contend on the same counter document, so Firestore retries
// the loser instead of both computing the same "next" number.
async function reserveNextInvoiceNumber(transaction, counterRef, year) {
  const counterSnapshot = await transaction.get(counterRef)
  const nextSequence = counterSnapshot.exists
    ? Number(counterSnapshot.data()?.sequence ?? 0) + 1
    : (await findMaxExistingSequenceForYear(transaction, year)) + 1

  transaction.set(counterRef, { sequence: nextSequence, updatedAt: getServerTimestamp() })

  return `${INVOICE_NUMBER_PREFIX}-${year}-${String(nextSequence).padStart(3, '0')}`
}

async function listInvoicesForClient(clientId, propertySlug = '') {
  const normalizedClientId = String(clientId ?? '').trim()
  const normalizedPropertySlug = String(propertySlug ?? '').trim()

  if (!normalizedClientId) {
    throw new HttpError(400, 'A client id is required.')
  }

  try {
    const snapshot = await getDb().collection(INVOICE_COLLECTION).where('clientId', '==', normalizedClientId).get()
    return snapshot.docs
      .map((document) => normalizeStoredInvoiceRecord(document.id, document.data()))
      .filter((invoice) => !normalizedPropertySlug || invoice.propertySlugs.includes(normalizedPropertySlug))
      .sort((a, b) => (a.issueDate < b.issueDate ? 1 : a.issueDate > b.issueDate ? -1 : 0))
  } catch (error) {
    if (isFirestoreUnavailableError(error)) {
      throw new HttpError(503, 'The invoices service is temporarily unavailable.')
    }

    throw error
  }
}

async function getInvoice(id) {
  const normalizedId = String(id ?? '').trim()

  if (!normalizedId) {
    throw new HttpError(400, 'An invoice id is required.')
  }

  const snapshot = await getDb().collection(INVOICE_COLLECTION).doc(normalizedId).get()

  if (!snapshot.exists) {
    throw new HttpError(404, 'That invoice could not be found.')
  }

  return normalizeStoredInvoiceRecord(snapshot.id, snapshot.data())
}

async function createInvoice(payload, adminUser) {
  const invoice = normalizeInvoiceDraft(payload)
  const year = Number(invoice.issueDate.slice(0, 4))
  const amountTotal = computeAmountTotal(invoice.lineItems)

  if (Number(amountTotal) < 0) {
    throw new HttpError(400, 'Invoice total cannot be negative.')
  }

  const db = getDb()
  const docRef = db.collection(INVOICE_COLLECTION).doc()
  const counterRef = db.collection(INVOICE_COUNTER_COLLECTION).doc(String(year))

  await db.runTransaction(async (transaction) => {
    const invoiceNumber = await reserveNextInvoiceNumber(transaction, counterRef, year)

    transaction.set(docRef, {
      invoiceNumber,
      clientId: invoice.clientId,
      propertySlugs: invoice.propertySlugs,
      lineItems: invoice.lineItems,
      amountTotal,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      serviceStartDate: invoice.serviceStartDate,
      serviceEndDate: invoice.serviceEndDate,
      analyticsStartDate: invoice.analyticsStartDate,
      analyticsEndDate: invoice.analyticsEndDate,
      analyticsSnapshots: invoice.analyticsSnapshots,
      engagementSnapshots: invoice.engagementSnapshots,
      facebookPostSnapshots: invoice.facebookPostSnapshots,
      socialPostSnapshots: invoice.socialPostSnapshots,
      socialMarketingReport: invoice.socialMarketingReport,
      status: 'draft',
      notes: invoice.notes,
      createdAt: getServerTimestamp(),
      updatedAt: getServerTimestamp(),
      createdBy: adminUser.email || adminUser.uid,
    })
  })

  const savedSnapshot = await docRef.get()
  return normalizeStoredInvoiceRecord(savedSnapshot.id, savedSnapshot.data())
}

async function updateInvoiceStatus(id, status) {
  const normalizedId = String(id ?? '').trim()

  if (!normalizedId) {
    throw new HttpError(400, 'An invoice id is required.')
  }

  const normalizedStatus = String(status ?? '').trim()

  if (!INVOICE_STATUSES.has(normalizedStatus)) {
    throw new HttpError(400, `Status must be one of: ${Array.from(INVOICE_STATUSES).join(', ')}.`)
  }

  const docRef = getDb().collection(INVOICE_COLLECTION).doc(normalizedId)
  const snapshot = await docRef.get()

  if (!snapshot.exists) {
    throw new HttpError(404, 'That invoice could not be found.')
  }

  await docRef.update({ status: normalizedStatus, updatedAt: getServerTimestamp() })

  const savedSnapshot = await docRef.get()
  return normalizeStoredInvoiceRecord(savedSnapshot.id, savedSnapshot.data())
}

async function updateInvoiceSocialMarketing(id, { socialMarketingReport, socialPostSnapshots } = {}) {
  const normalizedId = String(id ?? '').trim()

  if (!normalizedId) {
    throw new HttpError(400, 'An invoice id is required.')
  }

  const docRef = getDb().collection(INVOICE_COLLECTION).doc(normalizedId)
  const snapshot = await docRef.get()

  if (!snapshot.exists) {
    throw new HttpError(404, 'That invoice could not be found.')
  }

  if (snapshot.data()?.status !== 'draft') {
    throw new HttpError(400, 'Only draft invoices can refresh social marketing stats.')
  }

  await docRef.update({
    socialMarketingReport: normalizeSocialMarketingReport(socialMarketingReport),
    socialPostSnapshots: normalizeSocialPostSnapshots(socialPostSnapshots),
    updatedAt: getServerTimestamp(),
  })

  const savedSnapshot = await docRef.get()
  return normalizeStoredInvoiceRecord(savedSnapshot.id, savedSnapshot.data())
}

// Only 'draft' (never sent to the client) and 'void' (already retracted) invoices can be
// hard-deleted - anything else represents real billing activity a client may have already
// seen or paid, and deleting it would erase that record with no trace it ever existed.
// Voiding (via updateInvoiceStatus) is the correct way to retire a sent/paid/overdue
// invoice: it keeps the record while marking it no longer in effect.
const DELETABLE_INVOICE_STATUSES = new Set(['draft', 'void'])

async function deleteInvoice(id) {
  const normalizedId = String(id ?? '').trim()

  if (!normalizedId) {
    throw new HttpError(400, 'An invoice id is required.')
  }

  const docRef = getDb().collection(INVOICE_COLLECTION).doc(normalizedId)
  const snapshot = await docRef.get()

  if (!snapshot.exists) {
    throw new HttpError(404, 'That invoice could not be found.')
  }

  if (!DELETABLE_INVOICE_STATUSES.has(snapshot.data()?.status)) {
    throw new HttpError(
      400,
      'Only draft or void invoices can be deleted. Set this invoice to void instead to retire it without losing the billing record.',
    )
  }

  await docRef.delete()
}

exports.listInvoicesForClient = listInvoicesForClient
exports.getInvoice = getInvoice
exports.createInvoice = createInvoice
exports.updateInvoiceStatus = updateInvoiceStatus
exports.updateInvoiceSocialMarketing = updateInvoiceSocialMarketing
exports.deleteInvoice = deleteInvoice
exports.INVOICE_COLLECTION = INVOICE_COLLECTION
exports._test = {
  normalizeAnalyticsSnapshot,
  normalizeInvoiceDraft,
  normalizeStoredInvoiceRecord,
}
