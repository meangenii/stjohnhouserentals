const sharp = require('sharp')
const { getClient } = require('./clientRepository')
const { getEmailTransport } = require('./emailTransport')
const { HttpError } = require('./firebaseAdmin')
const {
  getPropertyAnalyticsReport,
  normalizeAnalyticsDateRange,
  resolveAnalyticsDateRangeToIsoDates,
} = require('./analyticsRepository')
const { getPropertyEngagementSummary } = require('./engagementRepository')
const { getInvoice } = require('./invoiceRepository')
const {
  createInvoicePdfBuffer,
  formatInvoiceCurrency,
  formatInvoiceDate,
  getInvoicePdfFilename,
} = require('./invoicePdf')
const { getAdminPropertiesBySlug } = require('./propertyRepository')
const { getSiteShellContent } = require('./siteContentRepository')
const { companyName: COMPANY_NAME, payeeName: PAYEE_NAME } = require('../shared/invoiceBranding.json')

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ANALYTICS_SNAPSHOT_METRIC_KEYS = ['views', 'activeUsers', 'sessions']

async function getInvoiceDocumentContext(invoiceId) {
  const invoice = await getInvoice(invoiceId)
  const [client, properties] = await Promise.all([
    getClient(invoice.clientId),
    getAdminPropertiesBySlug(invoice.propertySlugs),
  ])
  const resolvedProperties = properties.filter(Boolean)
  const invoiceWithAnalytics = await ensureInvoiceAnalyticsSnapshots(invoice, resolvedProperties)

  return {
    invoice: invoiceWithAnalytics,
    client,
    properties: resolvedProperties,
  }
}

function getSnapshotPropertySlugs(snapshots) {
  return new Set(
    (Array.isArray(snapshots) ? snapshots : [])
      .map((snapshot) => String(snapshot?.propertySlug ?? '').trim())
      .filter(Boolean),
  )
}

function getMissingSnapshotProperties(invoice, properties, field) {
  const invoicePropertySlugs = new Set(
    (Array.isArray(invoice?.propertySlugs) ? invoice.propertySlugs : [])
      .map((slug) => String(slug ?? '').trim())
      .filter(Boolean),
  )
  const snapshotSlugs = getSnapshotPropertySlugs(invoice?.[field])

  return properties.filter((property) => {
    const slug = String(property?.slug ?? '').trim()
    return slug && invoicePropertySlugs.has(slug) && !snapshotSlugs.has(slug)
  })
}

function getSnapshotForProperty(snapshots, propertySlug) {
  const normalizedSlug = String(propertySlug ?? '').trim()

  if (!normalizedSlug) {
    return null
  }

  return (Array.isArray(snapshots) ? snapshots : [])
    .find((snapshot) => String(snapshot?.propertySlug ?? '').trim() === normalizedSlug) ?? null
}

function snapshotMatchesDateRange(snapshot, dateRange) {
  const expectedStartDate = String(dateRange?.startDate ?? '').trim()
  const expectedEndDate = String(dateRange?.endDate ?? '').trim()
  const snapshotStartDate = String(snapshot?.dateRange?.startDate ?? snapshot?.report?.dateRange?.startDate ?? '').trim()
  const snapshotEndDate = String(snapshot?.dateRange?.endDate ?? snapshot?.report?.dateRange?.endDate ?? '').trim()

  return Boolean(expectedStartDate && expectedEndDate && snapshotStartDate === expectedStartDate && snapshotEndDate === expectedEndDate)
}

function hasPositiveAnalyticsSnapshotMetrics(snapshot) {
  const metrics = snapshot?.metrics ?? snapshot?.report?.metrics ?? {}

  return ANALYTICS_SNAPSHOT_METRIC_KEYS.some((key) => {
    const value = Number(metrics?.[key])
    return Number.isFinite(value) && value > 0
  })
}

function getAnalyticsPropertiesToRefresh(invoice, properties, analyticsDateRange) {
  const invoicePropertySlugs = new Set(
    (Array.isArray(invoice?.propertySlugs) ? invoice.propertySlugs : [])
      .map((slug) => String(slug ?? '').trim())
      .filter(Boolean),
  )

  return properties.filter((property) => {
    const slug = String(property?.slug ?? '').trim()

    if (!slug || !invoicePropertySlugs.has(slug)) {
      return false
    }

    const snapshot = getSnapshotForProperty(invoice?.analyticsSnapshots, slug)

    return !snapshot || !snapshotMatchesDateRange(snapshot, analyticsDateRange) || !hasPositiveAnalyticsSnapshotMetrics(snapshot)
  })
}

function mergeSnapshotsByProperty(existingSnapshots, refreshedSnapshots) {
  const refreshedBySlug = new Map(
    (Array.isArray(refreshedSnapshots) ? refreshedSnapshots : [])
      .map((snapshot) => [String(snapshot?.propertySlug ?? '').trim(), snapshot])
      .filter(([slug]) => slug),
  )
  const mergedSnapshots = []
  const seenSlugs = new Set()

  ;(Array.isArray(existingSnapshots) ? existingSnapshots : []).forEach((snapshot) => {
    const slug = String(snapshot?.propertySlug ?? '').trim()

    if (!slug || seenSlugs.has(slug)) {
      return
    }

    mergedSnapshots.push(refreshedBySlug.get(slug) ?? snapshot)
    seenSlugs.add(slug)
  })

  refreshedBySlug.forEach((snapshot, slug) => {
    if (!seenSlugs.has(slug)) {
      mergedSnapshots.push(snapshot)
    }
  })

  return mergedSnapshots
}

function createAnalyticsSnapshot(property, report, capturedAt) {
  return {
    propertySlug: property.slug,
    propertyName: String(property.name ?? '').trim(),
    capturedAt,
    status: report?.status || 'unavailable',
    message: String(report?.message ?? '').trim(),
    dateRange: {
      startDate: String(report?.dateRange?.startDate ?? '').trim(),
      endDate: String(report?.dateRange?.endDate ?? '').trim(),
    },
    pagePaths: Array.isArray(report?.pagePaths) ? report.pagePaths : [],
    pageTitles: Array.isArray(report?.pageTitles) ? report.pageTitles : [],
    dataAvailability: report?.dataAvailability ?? null,
    metrics: report?.metrics ?? {},
    daily: Array.isArray(report?.daily) ? report.daily : [],
    sources: Array.isArray(report?.sources) ? report.sources : [],
  }
}

function createEngagementSnapshot(property, report, capturedAt) {
  return {
    propertySlug: property.slug,
    propertyName: String(property.name ?? '').trim(),
    capturedAt,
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
    counts: report?.counts ?? {},
    totalEvents: report?.totalEvents ?? 0,
  }
}

async function ensureInvoiceAnalyticsSnapshots(invoice, properties) {
  const analyticsDateRange = normalizeAnalyticsDateRange({
    startDate: invoice.analyticsStartDate,
    endDate: invoice.analyticsEndDate,
  })
  const analyticsPropertiesToRefresh = getAnalyticsPropertiesToRefresh(invoice, properties, analyticsDateRange)
  const missingEngagementProperties = getMissingSnapshotProperties(invoice, properties, 'engagementSnapshots')

  if (analyticsPropertiesToRefresh.length === 0 && missingEngagementProperties.length === 0) {
    return invoice
  }

  const engagementDateRange = resolveAnalyticsDateRangeToIsoDates(analyticsDateRange)
  const capturedAt = new Date().toISOString()
  const [analyticsReports, engagementReports] = await Promise.all([
    Promise.all(analyticsPropertiesToRefresh.map((property) => getPropertyAnalyticsReport(property, analyticsDateRange))),
    Promise.all(
      missingEngagementProperties.map((property) =>
        getPropertyEngagementSummary({
          itemType: 'property',
          itemId: property.slug,
          startDate: engagementDateRange.startDate,
          endDate: engagementDateRange.endDate,
        }),
      ),
    ),
  ])
  const analyticsSnapshots = analyticsPropertiesToRefresh.map((property, index) => createAnalyticsSnapshot(property, analyticsReports[index], capturedAt))
  const engagementSnapshots = missingEngagementProperties.map((property, index) => createEngagementSnapshot(property, engagementReports[index], capturedAt))

  return {
    ...invoice,
    analyticsSnapshots: mergeSnapshotsByProperty(invoice.analyticsSnapshots, analyticsSnapshots),
    engagementSnapshots: [...(Array.isArray(invoice.engagementSnapshots) ? invoice.engagementSnapshots : []), ...engagementSnapshots],
  }
}

// PDFKit only embeds PNG/JPEG, but the site logo can be uploaded in any format (e.g. AVIF),
// so this normalizes it to PNG. Any failure here just omits the logo rather than failing the invoice.
// The converted buffer is cached per logo URL for the life of the warm instance, since the
// fetch + re-encode is otherwise redone on every single invoice PDF/email even though the
// site logo rarely changes.
let cachedLogoImage = null

async function getInvoiceLogoImage() {
  try {
    const siteShell = await getSiteShellContent()
    const logoUrl = String(siteShell?.header?.logo?.url ?? '').trim()

    if (!logoUrl) {
      return null
    }

    if (cachedLogoImage?.logoUrl === logoUrl) {
      return cachedLogoImage.buffer
    }

    const response = await fetch(logoUrl)

    if (!response.ok) {
      return null
    }

    const sourceBuffer = Buffer.from(await response.arrayBuffer())
    const buffer = await sharp(sourceBuffer).png().toBuffer()

    cachedLogoImage = { logoUrl, buffer }
    return buffer
  } catch {
    return null
  }
}

async function createInvoicePdfDownload(invoiceId) {
  const context = await getInvoiceDocumentContext(invoiceId)
  const logoImage = await getInvoiceLogoImage()
  const buffer = await createInvoicePdfBuffer({ ...context, logoImage })

  return {
    ...context,
    buffer,
    contentType: 'application/pdf',
    filename: getInvoicePdfFilename(context.invoice),
  }
}

function buildInvoiceEmailText({ invoice, client, properties }) {
  const propertyNames = properties.map((property) => property.name || property.slug).filter(Boolean)
  const recipientName = client.contactName || client.businessName || 'there'

  return [
    `Hello ${recipientName},`,
    '',
    `Attached is invoice ${invoice.invoiceNumber} from ${COMPANY_NAME}.`,
    propertyNames.length ? `Property: ${propertyNames.join(', ')}` : '',
    `Invoice date: ${formatInvoiceDate(invoice.issueDate)}`,
    invoice.dueDate ? `Due date: ${formatInvoiceDate(invoice.dueDate)}` : '',
    `Amount due: ${formatInvoiceCurrency(invoice.amountTotal)}`,
    '',
    `Please make checks payable to ${PAYEE_NAME}.`,
    '',
    'Thank you,',
    COMPANY_NAME,
  ].filter(Boolean).join('\n')
}

async function emailInvoicePdf(invoiceId) {
  const emailSetup = getEmailTransport()

  if (!emailSetup) {
    throw new HttpError(503, 'SMTP email delivery is not configured.')
  }

  const download = await createInvoicePdfDownload(invoiceId)
  const recipientEmail = String(download.client.email ?? '').trim().toLowerCase()

  if (!recipientEmail || !EMAIL_PATTERN.test(recipientEmail)) {
    throw new HttpError(400, 'This client does not have a valid email address.')
  }

  try {
    await emailSetup.transport.sendMail({
      from: `"${emailSetup.config.fromName}" <${emailSetup.config.fromEmail}>`,
      to: recipientEmail,
      subject: `Invoice ${download.invoice.invoiceNumber} from ${COMPANY_NAME}`,
      text: buildInvoiceEmailText(download),
      attachments: [
        {
          filename: download.filename,
          content: download.buffer,
          contentType: download.contentType,
        },
      ],
    })
  } catch (error) {
    throw new HttpError(
      502,
      `Invoice email could not be sent: ${error instanceof Error ? error.message : 'Email delivery failed.'}`,
    )
  }

  return {
    delivered: true,
    recipientEmail,
    filename: download.filename,
    invoice: download.invoice,
  }
}

exports.createInvoicePdfDownload = createInvoicePdfDownload
exports.emailInvoicePdf = emailInvoicePdf
exports.ensureInvoiceAnalyticsSnapshots = ensureInvoiceAnalyticsSnapshots
exports._test = {
  createAnalyticsSnapshot,
  createEngagementSnapshot,
  getAnalyticsPropertiesToRefresh,
  getMissingSnapshotProperties,
  hasPositiveAnalyticsSnapshotMetrics,
  mergeSnapshotsByProperty,
  snapshotMatchesDateRange,
}
