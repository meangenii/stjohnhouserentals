const { GoogleAuth } = require('google-auth-library')
const { HttpError } = require('./firebaseAdmin')
const { primeApplicationDefaultCredentialsFromFirebaseCli } = require('./firebaseCliCredentialBootstrap')

const ANALYTICS_DATA_API_ROOT = 'https://analyticsdata.googleapis.com/v1beta'
const ANALYTICS_READONLY_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly'
const DEFAULT_DATE_RANGE = {
  startDate: '30daysAgo',
  endDate: 'today',
}
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MAX_CUSTOM_DATE_RANGE_DAYS = 366

let authClientPromise = null

function normalizeString(value) {
  return String(value ?? '').trim()
}

function normalizePropertyId(value) {
  return normalizeString(value).replace(/^properties\//, '')
}

function getAnalyticsPropertyIds() {
  return Array.from(
    new Set(
      [
        process.env.GOOGLE_ANALYTICS_PROPERTY_IDS,
        process.env.GOOGLE_ANALYTICS_PROPERTY_ID,
        process.env.GA4_PROPERTY_ID,
        process.env.FIREBASE_ANALYTICS_PROPERTY_ID,
      ]
        .flatMap((value) => normalizeString(value).split(/[,\s]+/))
        .map((value) => normalizePropertyId(value))
        .filter(Boolean),
    ),
  )
}

function normalizePagePath(value) {
  const candidate = normalizeString(value)

  if (!candidate) {
    return ''
  }

  let pathname

  try {
    pathname = new URL(candidate).pathname
  } catch {
    pathname = candidate.split(/[?#]/, 1)[0]
  }

  if (!pathname.startsWith('/')) {
    pathname = `/${pathname}`
  }

  return pathname === '/' ? '/' : pathname.replace(/\/+$/, '')
}

function safeDecodeRouteSegment(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function safeEncodeRouteSegment(value) {
  try {
    return encodeURIComponent(value)
  } catch {
    return value
  }
}

function addPathShapes(bucket, value) {
  bucket.add(value)

  if (value !== '/') {
    bucket.add(`${value}/`)

    if (!/\.html$/i.test(value)) {
      bucket.add(`${value}.html`)
    }
  }
}

function addPagePathCandidate(bucket, value) {
  const normalized = normalizePagePath(value)

  if (!normalized) {
    return
  }

  addPathShapes(bucket, normalized)

  const decodedPath = normalized
    .split('/')
    .map((segment) => safeDecodeRouteSegment(segment))
    .join('/')

  if (decodedPath !== normalized) {
    addPathShapes(bucket, decodedPath)
  }

  const encodedPath = decodedPath
    .split('/')
    .map((segment, index) => (index === 0 ? segment : safeEncodeRouteSegment(segment)))
    .join('/')

  if (encodedPath !== normalized) {
    addPathShapes(bucket, encodedPath)
  }
}

function slugifyRouteSegment(value) {
  return normalizeString(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/%([0-9a-f]{2})/gi, '-$1')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-')
}

function getSlugPathSegments(slug) {
  const base = normalizeString(slug)

  if (!base) {
    return []
  }

  const decodedBase = safeDecodeRouteSegment(base)
  const directCandidates = [base, decodedBase]
  const apostropheCandidates = directCandidates.flatMap((value) => [
    value,
    value.replaceAll("'", '\u2019'),
    value.replaceAll('\u2019', "'"),
  ])
  const readableCandidates = apostropheCandidates.flatMap((value) => [
    value,
    value.replace(/['\u2019]/g, ''),
    value.replace(/['\u2019]/g, '-'),
  ])
  const percentByteCandidate = base.replace(/%([0-9a-f]{2})/gi, '-$1').replace(/-+/g, '-').toLowerCase()

  return Array.from(
    new Set(
      [...readableCandidates, percentByteCandidate, ...readableCandidates.map((value) => slugifyRouteSegment(value))]
        .flatMap((value) => [value, safeEncodeRouteSegment(value)])
        .map((value) => normalizeString(value))
        .filter(Boolean),
    ),
  )
}

function getPropertyTitleCandidates(property = {}) {
  return Array.from(
    new Set(
      [property.name, property.pageTitle, property.title]
        .flatMap((value) => {
          const normalized = normalizeString(value)

          if (!normalized) {
            return []
          }

          const baseTitle = normalized.split('|', 1)[0].trim()

          return [normalized, baseTitle]
        })
        .filter((value) => value.length >= 4),
    ),
  )
}

function parseDateOnly(value) {
  const normalized = normalizeString(value)

  if (!DATE_ONLY_PATTERN.test(normalized)) {
    return null
  }

  const [year, month, day] = normalized.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))

  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null
  }

  return date
}

function normalizeAnalyticsDateRange({ startDate, endDate } = {}) {
  const normalizedStartDate = normalizeString(startDate)
  const normalizedEndDate = normalizeString(endDate)

  if (!normalizedStartDate && !normalizedEndDate) {
    return { ...DEFAULT_DATE_RANGE }
  }

  if (normalizedStartDate === DEFAULT_DATE_RANGE.startDate && normalizedEndDate === DEFAULT_DATE_RANGE.endDate) {
    return { ...DEFAULT_DATE_RANGE }
  }

  const parsedStartDate = parseDateOnly(normalizedStartDate)
  const parsedEndDate = parseDateOnly(normalizedEndDate)

  if (!parsedStartDate || !parsedEndDate) {
    throw new HttpError(400, 'Analytics start and end dates must both be valid dates (YYYY-MM-DD).')
  }

  if (parsedStartDate > parsedEndDate) {
    throw new HttpError(400, 'Analytics start date must be on or before the end date.')
  }

  const inclusiveDayCount = Math.round((parsedEndDate.getTime() - parsedStartDate.getTime()) / 86400000) + 1

  if (inclusiveDayCount > MAX_CUSTOM_DATE_RANGE_DAYS) {
    throw new HttpError(400, `Analytics date range must be ${MAX_CUSTOM_DATE_RANGE_DAYS} days or fewer.`)
  }

  return {
    startDate: normalizedStartDate,
    endDate: normalizedEndDate,
  }
}

function getPropertyPagePathCandidates(property = {}) {
  const candidates = new Set()

  addPagePathCandidate(candidates, property.path)

  const pathSlug = normalizePagePath(property.path).split('/').filter(Boolean).at(-1) ?? ''
  const slugSources = [property.slug, pathSlug]

  slugSources.flatMap((value) => getSlugPathSegments(value)).forEach((slug) => {
    addPagePathCandidate(candidates, `/rental-properties/${slug}`)
    addPagePathCandidate(candidates, `/1bedroom/${slug}`)
  })

  return Array.from(candidates)
}

async function getAuthClient() {
  if (!authClientPromise) {
    primeApplicationDefaultCredentialsFromFirebaseCli()

    const auth = new GoogleAuth({
      scopes: [ANALYTICS_READONLY_SCOPE],
    })

    authClientPromise = auth.getClient()
  }

  return authClientPromise
}

function createAnalyticsDimensionFilter({ pagePaths = [], pageTitles = [] } = {}) {
  const pagePathExpressions = pagePaths.map((pagePath) => ({
    filter: {
      fieldName: 'pagePath',
      stringFilter: {
        matchType: 'EXACT',
        value: pagePath,
        caseSensitive: false,
      },
    },
  }))
  const pageTitleExpressions = pageTitles.map((pageTitle) => ({
    filter: {
      fieldName: 'pageTitle',
      stringFilter: {
        matchType: 'CONTAINS',
        value: pageTitle,
        caseSensitive: false,
      },
    },
  }))
  const expressions = [...pagePathExpressions, ...pageTitleExpressions]

  if (expressions.length === 1) {
    return expressions[0]
  }

  return {
    orGroup: {
      expressions,
    },
  }
}

async function runAnalyticsReport(propertyId, body) {
  const authClient = await getAuthClient()
  const response = await authClient.request({
    url: `${ANALYTICS_DATA_API_ROOT}/properties/${encodeURIComponent(propertyId)}:runReport`,
    method: 'POST',
    data: body,
  })

  return response.data ?? {}
}

function readMetricValue(row, index) {
  const rawValue = row?.metricValues?.[index]?.value
  const numericValue = Number(rawValue)
  return Number.isFinite(numericValue) ? numericValue : 0
}

function readDimensionValue(row, index) {
  return normalizeString(row?.dimensionValues?.[index]?.value)
}

function buildEmptyMetrics() {
  return {
    activeUsers: 0,
    averageSessionDuration: 0,
    engagementRate: 0,
    sessions: 0,
    views: 0,
  }
}

function getWeightedMetricAverage(reports, metricName, weightName = 'sessions') {
  const weightedReports = reports
    .map((report) => ({
      value: Number(report?.metrics?.[metricName]),
      weight: Number(report?.metrics?.[weightName]),
    }))
    .filter(({ value, weight }) => Number.isFinite(value) && Number.isFinite(weight) && weight > 0)

  if (weightedReports.length > 0) {
    const totalWeight = weightedReports.reduce((total, report) => total + report.weight, 0)
    const weightedTotal = weightedReports.reduce((total, report) => total + report.value * report.weight, 0)

    return totalWeight > 0 ? weightedTotal / totalWeight : 0
  }

  const values = reports
    .map((report) => Number(report?.metrics?.[metricName]))
    .filter((value) => Number.isFinite(value) && value > 0)

  return values.length > 0 ? values.reduce((total, value) => total + value, 0) / values.length : 0
}

function mergeAnalyticsMetrics(reports = []) {
  return {
    activeUsers: reports.reduce((total, report) => total + Number(report?.metrics?.activeUsers || 0), 0),
    averageSessionDuration: getWeightedMetricAverage(reports, 'averageSessionDuration'),
    engagementRate: getWeightedMetricAverage(reports, 'engagementRate'),
    sessions: reports.reduce((total, report) => total + Number(report?.metrics?.sessions || 0), 0),
    views: reports.reduce((total, report) => total + Number(report?.metrics?.views || 0), 0),
  }
}

function mergeAnalyticsDailyRows(reports = []) {
  const dailyByDate = new Map()

  reports.flatMap((report) => report?.daily ?? []).forEach((row) => {
    const date = normalizeString(row?.date)

    if (!date) {
      return
    }

    const existing = dailyByDate.get(date) || { date, views: 0, activeUsers: 0 }
    existing.views += Number(row?.views || 0)
    existing.activeUsers += Number(row?.activeUsers || 0)
    dailyByDate.set(date, existing)
  })

  return Array.from(dailyByDate.values()).sort((left, right) => left.date.localeCompare(right.date))
}

function mergeAnalyticsSourceRows(reports = []) {
  const sourcesByName = new Map()

  reports.flatMap((report) => report?.sources ?? []).forEach((row) => {
    const sourceMedium = normalizeString(row?.sourceMedium) || '(not set)'
    const existing = sourcesByName.get(sourceMedium) || { sourceMedium, sessions: 0 }
    existing.sessions += Number(row?.sessions || 0)
    sourcesByName.set(sourceMedium, existing)
  })

  return Array.from(sourcesByName.values())
    .sort((left, right) => right.sessions - left.sessions)
    .slice(0, 10)
}

function hasPositiveMetricValue(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0
}

function hasPositiveMetrics(metrics = {}) {
  return ['views', 'activeUsers', 'sessions'].some((key) => hasPositiveMetricValue(metrics?.[key]))
}

function normalizeGaDateOnly(value) {
  const source = normalizeString(value)

  if (/^\d{8}$/.test(source)) {
    return `${source.slice(0, 4)}-${source.slice(4, 6)}-${source.slice(6, 8)}`
  }

  return DATE_ONLY_PATTERN.test(source) ? source : ''
}

function createDataAvailability(dateRange, metrics = {}, dailyRows = []) {
  const activeDailyRows = (Array.isArray(dailyRows) ? dailyRows : [])
    .filter((row) => hasPositiveMetricValue(row?.views) || hasPositiveMetricValue(row?.activeUsers))
    .map((row) => normalizeGaDateOnly(row?.date))
    .filter(Boolean)
    .sort()
  const hasData = hasPositiveMetrics(metrics)

  if (!hasData) {
    return {
      status: 'none',
      hasData: false,
      requestedStartDate: String(dateRange?.startDate ?? '').trim(),
      requestedEndDate: String(dateRange?.endDate ?? '').trim(),
      dataStartDate: '',
      dataEndDate: '',
      message: 'No Google Analytics data was found for this property in the requested invoice period.',
    }
  }

  const dataStartDate = activeDailyRows[0] ?? ''
  const dataEndDate = activeDailyRows[activeDailyRows.length - 1] ?? ''
  const requestedStartDate = String(dateRange?.startDate ?? '').trim()
  const requestedEndDate = String(dateRange?.endDate ?? '').trim()
  const isPartial = Boolean(
    dataStartDate
      && dataEndDate
      && requestedStartDate
      && requestedEndDate
      && (dataStartDate > requestedStartDate || dataEndDate < requestedEndDate),
  )

  return {
    status: isPartial ? 'partial' : 'full',
    hasData: true,
    requestedStartDate,
    requestedEndDate,
    dataStartDate,
    dataEndDate,
    message: isPartial
      ? 'Google Analytics has matching activity for only part of the requested invoice period.'
      : '',
  }
}

function createAnalyticsUnavailableMessage(error) {
  const status = Number(error?.response?.status ?? error?.code ?? 0)
  const apiMessage = normalizeString(error?.response?.data?.error?.message || error?.message)

  if (status === 403) {
    return 'Google Analytics refused the report request. Grant the Cloud Functions service account Analytics Viewer access to the GA4 property and confirm the Analytics Data API is enabled.'
  }

  if (status === 404) {
    return 'Google Analytics could not find a configured GA4 property id. Check GOOGLE_ANALYTICS_PROPERTY_IDS or GOOGLE_ANALYTICS_PROPERTY_ID.'
  }

  return apiMessage || 'Google Analytics data is temporarily unavailable.'
}

async function getPropertyAnalyticsReportForPropertyId(propertyId, { dateRange, dimensionFilter }) {
  let summaryReport
  let dailyReport
  let sourceReport

  ;[summaryReport, dailyReport, sourceReport] = await Promise.all([
    runAnalyticsReport(propertyId, {
      dateRanges: [dateRange],
      dimensionFilter,
      metrics: [
        { name: 'screenPageViews' },
        { name: 'activeUsers' },
        { name: 'sessions' },
        { name: 'engagementRate' },
        { name: 'averageSessionDuration' },
      ],
    }),
    runAnalyticsReport(propertyId, {
      dateRanges: [dateRange],
      dimensions: [{ name: 'date' }],
      dimensionFilter,
      metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }],
      orderBys: [{ dimension: { dimensionName: 'date' } }],
      limit: 400,
    }),
    runAnalyticsReport(propertyId, {
      dateRanges: [dateRange],
      dimensions: [{ name: 'sessionSourceMedium' }],
      dimensionFilter,
      metrics: [{ name: 'sessions' }],
      orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
      limit: 10,
    }),
  ])

  const summaryRow = summaryReport.rows?.[0] ?? null
  const metrics = summaryRow
    ? {
        views: readMetricValue(summaryRow, 0),
        activeUsers: readMetricValue(summaryRow, 1),
        sessions: readMetricValue(summaryRow, 2),
        engagementRate: readMetricValue(summaryRow, 3),
        averageSessionDuration: readMetricValue(summaryRow, 4),
      }
    : buildEmptyMetrics()
  const daily = (dailyReport.rows ?? []).map((row) => ({
    date: readDimensionValue(row, 0),
    views: readMetricValue(row, 0),
    activeUsers: readMetricValue(row, 1),
  }))

  return {
    propertyId,
    metrics,
    daily,
    sources: (sourceReport.rows ?? []).map((row) => ({
      sourceMedium: readDimensionValue(row, 0),
      sessions: readMetricValue(row, 0),
    })),
  }
}

function mergeAnalyticsPropertyReports(reports = [], dateRange) {
  const metrics = mergeAnalyticsMetrics(reports)
  const daily = mergeAnalyticsDailyRows(reports)

  return {
    dataAvailability: createDataAvailability(dateRange, metrics, daily),
    metrics,
    daily,
    sources: mergeAnalyticsSourceRows(reports),
    dataPropertyIds: reports.filter((report) => hasPositiveMetrics(report?.metrics)).map((report) => report.propertyId),
  }
}

async function getPropertyAnalyticsReport(property = {}, requestedDateRange = {}) {
  const propertyIds = getAnalyticsPropertyIds()
  const pagePaths = getPropertyPagePathCandidates(property)
  const pageTitles = getPropertyTitleCandidates(property)
  const dateRange = normalizeAnalyticsDateRange(requestedDateRange)

  if (propertyIds.length === 0) {
    return {
      status: 'unconfigured',
      message: 'Set GOOGLE_ANALYTICS_PROPERTY_IDS or GOOGLE_ANALYTICS_PROPERTY_ID to the numeric GA4 property id(s) to show client property analytics.',
      pagePaths,
      pageTitles,
      dateRange,
      metrics: buildEmptyMetrics(),
      daily: [],
      sources: [],
    }
  }

  if (pagePaths.length === 0 && pageTitles.length === 0) {
    return {
      status: 'unavailable',
      message: 'This property does not have a public page path or title to query in Google Analytics.',
      pagePaths,
      pageTitles,
      propertyIds,
      dateRange,
      metrics: buildEmptyMetrics(),
      daily: [],
      sources: [],
    }
  }

  const dimensionFilter = createAnalyticsDimensionFilter({ pagePaths, pageTitles })
  const settledReports = await Promise.allSettled(
    propertyIds.map((propertyId) => getPropertyAnalyticsReportForPropertyId(propertyId, { dateRange, dimensionFilter })),
  )
  const reports = settledReports
    .filter((result) => result.status === 'fulfilled')
    .map((result) => result.value)

  if (reports.length === 0) {
    const firstError = settledReports.find((result) => result.status === 'rejected')?.reason

    return {
      status: 'unavailable',
      message: createAnalyticsUnavailableMessage(firstError),
      pagePaths,
      pageTitles,
      propertyId: propertyIds[0],
      propertyIds,
      dateRange,
      metrics: buildEmptyMetrics(),
      daily: [],
      sources: [],
    }
  }

  const mergedReport = mergeAnalyticsPropertyReports(reports, dateRange)

  return {
    status: 'ready',
    pagePaths,
    pageTitles,
    propertyId: propertyIds[0],
    propertyIds,
    dateRange,
    ...mergedReport,
  }
}

function getUtcDateOnly(date) {
  return date.toISOString().slice(0, 10)
}

function resolveAnalyticsDateRangeToIsoDates(dateRange) {
  const startDate = normalizeString(dateRange?.startDate)
  const endDate = normalizeString(dateRange?.endDate)

  if (DATE_ONLY_PATTERN.test(startDate) && DATE_ONLY_PATTERN.test(endDate)) {
    return { startDate, endDate }
  }

  // The default GA date range uses GA4's relative-date syntax ('30daysAgo'/'today'),
  // which non-GA consumers (e.g. the Firestore-backed engagement summary) can't parse -
  // resolve it to the literal calendar dates it represents.
  const now = new Date()
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

  return { startDate: getUtcDateOnly(thirtyDaysAgo), endDate: getUtcDateOnly(now) }
}

exports.getPropertyAnalyticsReport = getPropertyAnalyticsReport
exports.normalizeAnalyticsDateRange = normalizeAnalyticsDateRange
exports.resolveAnalyticsDateRangeToIsoDates = resolveAnalyticsDateRangeToIsoDates
exports._test = {
  getAnalyticsPropertyIds,
  getPropertyTitleCandidates,
  getPropertyPagePathCandidates,
  mergeAnalyticsPropertyReports,
}
