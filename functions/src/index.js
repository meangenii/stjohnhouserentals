const { withContentMutationGate, needsContentMutationGate, assertNoDeletedPropertyImages } = require('./contentMutationGate')
const { deletePropertyRecord } = require('./propertyDeletion')
const { onRequest } = require('firebase-functions/v2/https')
const { handleLinksDirectoryRequest } = require('./linksDirectoryRoutes')
const { handleLinksMediaRequest } = require('./linksMediaRoutes')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { listAdvertiseInquiries, saveAdvertiseInquiry } = require('./advertiseInquiryRepository')
const { getCalendarAvailability } = require('./calendarRepository')
const {
  createManagedBackupExport,
  createStagingClone,
  deployStagingPreview,
  getBackupOperationsStatus,
  getBackupWorkspaceStatus,
  switchPublicSiteTarget,
} = require('./backupAdminRepository')
const { archiveClient, getClient, importClientsFromProperties, listClients, saveClient } = require('./clientRepository')
const { deletePayment, listPaymentsForClient, recordPayment } = require('./paymentRepository')
const { createInvoicePdfDownload, emailInvoicePdf, ensureInvoiceAnalyticsSnapshots } = require('./invoiceDeliveryRepository')
const {
  createInvoice,
  deleteInvoice,
  getInvoice,
  listInvoicesForClient,
  updateInvoiceSocialMarketing,
  updateInvoiceStatus,
} = require('./invoiceRepository')
const {
  getPropertyAnalyticsReport,
  normalizeAnalyticsDateRange,
  resolveAnalyticsDateRangeToIsoDates,
} = require('./analyticsRepository')
const { getLikeSummary, toggleLike } = require('./likeRepository')
const { getPropertyEngagementSummary, recordEngagementEvent } = require('./engagementRepository')
const {
  createSocialPost,
  createSocialVideoUpload,
  deleteSocialPost,
  findFacebookPostsForProperty,
  findSocialPostsForProperty,
  getPropertySocialSummary,
  getSocialConnectionStatus,
  hideExternalSocialPost,
  lookupFacebookPostByUrl,
  refreshSocialPostMetrics,
  retrySocialPost,
  setSocialPostHidden,
  SOCIAL_MEDIA_SECRETS,
  updateSocialPost,
} = require('./socialPostRepository')
const {
  getCharterBySlug,
  deleteCharterRecord,
  listAllCharters,
  listCharters,
  publishCharterRecord,
  resetCharterRecordsToSeed,
  saveCharterRecord,
  seedCharterRecords,
} = require('./charterRepository')
const {
  HttpError,
  getLiveFirestoreDatabaseId,
  getStagingFirestoreDatabaseId,
  isDefaultFirestoreDatabaseId,
  requireAdminUser,
  requireOwnerUser,
  runWithRuntimeContext,
} = require('./firebaseAdmin')
const {
  getAdminPropertiesBySlug,
  getAdminPropertyBySlug,
  getPropertyBySlug,
  listAllProperties,
  listBedroomGroups,
  listProperties,
  listPropertySummaries,
  publishPropertyRecord,
  resetPropertyRecordsToSeed,
  savePropertyRecord,
  setPropertyActiveState,
  setPropertyBillingInfo,
  setPropertyClientId,
  seedPropertyRecords,
} = require('./propertyRepository')
const {
  convertMediaAssetsToAvif,
  createMediaFolder,
  deleteMediaAsset,
  deleteMediaAssets,
  deleteMediaFolder,
  findMediaUsage,
  listMediaLibrary,
  moveMediaAssets,
  uploadMediaAsset,
} = require('./mediaRepository')
const { acquireLock, getLockStatus, heartbeatLock, listLockStatuses, releaseLock, takeOverLock } = require('./editLockRepository')
const {
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemap,
  createCharterRoute,
  createNotFoundRoute,
  createPropertyRoute,
  createSeoRoutes,
  createStaticRoutes,
  createStructuredPageRoutes,
  getCanonicalPath,
  injectPrerenderHead,
  normalizePathname,
} = require('./seoRenderer')
const {
  getAdminSiteShellContent,
  getAdminStructuredPageContent,
  getStructuredPageRevision,
  getSiteShellContent,
  getStructuredPageContent,
  listAdminPageInventory,
  listAdminStructuredPages,
  listDeletedStructuredPages,
  listStructuredPageRevisions,
  listPageInventory,
  listPublishedStructuredPageContent,
  listStructuredPages,
  publishSiteShellContent,
  publishStructuredPageContent,
  resetSiteShellContentToSeed,
  resetStructuredPageContentToSeed,
  restoreDeletedStructuredPage,
  restoreStructuredPageRevision,
  saveSiteShellContent,
  saveStructuredPageContent,
  seedSiteContentRecords,
} = require('./siteContentRepository')
const {
  matchAdminStructuredPageDocumentPath,
  matchAdminStructuredPagePublishPath,
  matchAdminStructuredPageRevisionListPath,
} = require('./siteApiRoutes')

const startedAt = new Date().toISOString()

const publicSiteConfig = {
  siteName: 'St. John House Rentals',
  phase: 'structured-content migration',
  stack: ['react', 'firebase-hosting', 'cloud-functions', 'firestore'],
  contentSource: 'Firestore-backed site shell, pages, properties, and charters',
  routes: [
    '/',
    '/about-us',
    '/st-john-rentals',
    '/for-rent',
    '/property-for-sale',
    '/car-barge-information',
    '/passenger-ferry',
    '/cars',
    '/boats',
    '/map',
    '/advertise',
    '/ferrys',
    '/privacy-policy',
    '/terms-of-agreement',
    '/rental-properties/:slug',
    '/charter-boat-rentals/:slug',
    '/admin',
  ],
}

const PUBLIC_AVAILABILITY_CACHE_CONTROL = 'public, max-age=300, s-maxage=300, stale-while-revalidate=1800'
// Every ordinary page view (not just bots) goes through this Cloud Function once the catch-most
// hosting rewrite is in place, so this must be edge-cacheable rather than no-store - a short
// max-age keeps published content changes visible within minutes while letting Firebase Hosting's
// CDN absorb repeat traffic instead of invoking the function on every page load.
const PUBLIC_SEO_CACHE_CONTROL = 'public, max-age=60, s-maxage=600, stale-while-revalidate=86400'
const DEFAULT_SITE_API_CORS_ORIGINS = [
  /^http:\/\/localhost(?::\d+)?$/i,
  /^http:\/\/127\.0\.0\.1(?::\d+)?$/i,
  'https://stjohnhouserentals.com',
  'https://www.stjohnhouserentals.com',
  'https://st-john-house-rentals.firebaseapp.com',
  'https://st-john-house-rentals.web.app',
]

function getSiteApiCorsOrigins() {
  const configuredOrigins = String(process.env.SITE_API_CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  return [...DEFAULT_SITE_API_CORS_ORIGINS, ...configuredOrigins]
}

const SITE_API_FUNCTION_OPTIONS = {
  region: 'us-central1',
  cors: getSiteApiCorsOrigins(),
  memory: '1GiB',
  timeoutSeconds: 540,
}
// Bound only to the dedicated social-media Cloud Function (see createSocialApiFunction
// below), not the main siteApi/siteApiStaging functions - those serve every other route
// (properties, clients, invoices, likes, engagement) and must be deployable even if the
// Facebook secret hasn't been provisioned yet, since Functions v2 requires a `secrets:`
// entry's secret to already exist in Secret Manager at deploy time.
const SOCIAL_API_FUNCTION_OPTIONS = {
  ...SITE_API_FUNCTION_OPTIONS,
  secrets: SOCIAL_MEDIA_SECRETS,
}
const SITE_SEO_FUNCTION_OPTIONS = {
  region: 'us-central1',
}
const INDEX_SHELL_PATH = join(__dirname, 'generated', 'indexShell.html')
const FALLBACK_INDEX_SHELL = [
  '<!doctype html>',
  '<html lang="en">',
  '  <head>',
  '    <meta charset="UTF-8" />',
  '    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
  '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
  '    <title>St. John House Rentals</title>',
  '  </head>',
  '  <body>',
  '    <div id="root"></div>',
  '  </body>',
  '</html>',
].join('\n')
let cachedIndexShell = ''

function sendAvailabilityJson(response, payload) {
  response.set('Cache-Control', PUBLIC_AVAILABILITY_CACHE_CONTROL)
  response.json(payload)
}

function loadIndexShell() {
  if (cachedIndexShell) {
    return cachedIndexShell
  }

  try {
    cachedIndexShell = readFileSync(INDEX_SHELL_PATH, 'utf8')
  } catch {
    cachedIndexShell = FALLBACK_INDEX_SHELL
  }

  return cachedIndexShell
}

function normalizeRequestPath(pathname) {
  const normalizedPath = String(pathname ?? '').replace(/^\/+/, '')
  const apiPrefixes = new Set(['api', 'siteApi', 'siteApiStaging'])

  if (apiPrefixes.has(normalizedPath)) {
    return ''
  }

  return normalizedPath.replace(/^(?:api|siteApi|siteApiStaging)\/+/, '')
}

function sendError(response, error, path) {
  if (error instanceof HttpError) {
    console.warn('siteApi request failed', {
      path,
      status: error.status,
      message: error.message,
    })
    response.status(error.status).json({
      error: 'request-failed',
      message: error.message,
      ...error.details,
    })
    return
  }

  console.error('siteApi unexpected error', {
    path,
    message: error instanceof Error ? error.message : 'Unexpected siteApi error',
    stack: error instanceof Error ? error.stack : undefined,
  })
  response.status(500).json({
    error: 'internal',
    message: 'An unexpected error occurred. Please try again shortly.',
    path,
  })
}

function analyticsSnapshotMatchesDateRange(snapshot, dateRange) {
  const report = snapshot?.report ?? snapshot
  const expectedStartDate = String(dateRange?.startDate ?? '').trim()
  const expectedEndDate = String(dateRange?.endDate ?? '').trim()
  const snapshotStartDate = String(report?.dateRange?.startDate ?? '').trim()
  const snapshotEndDate = String(report?.dateRange?.endDate ?? '').trim()

  return Boolean(expectedStartDate && expectedEndDate && snapshotStartDate === expectedStartDate && snapshotEndDate === expectedEndDate)
}

function hasPositiveAnalyticsSnapshotMetrics(snapshot) {
  const report = snapshot?.report ?? snapshot
  const metrics = report?.metrics ?? {}

  return ['views', 'activeUsers', 'sessions'].some((key) => {
    const value = Number(metrics?.[key])
    return Number.isFinite(value) && value > 0
  })
}

function shouldUseProvidedAnalyticsSnapshot(snapshot, propertySlug, analyticsDateRange) {
  const report = snapshot?.report ?? snapshot

  return (
    String(snapshot?.propertySlug ?? '').trim() === propertySlug
    && report?.status === 'ready'
    && analyticsSnapshotMatchesDateRange(snapshot, analyticsDateRange)
    && hasPositiveAnalyticsSnapshotMetrics(snapshot)
  )
}

function getSeoRequestPathname(request) {
  const urlPath = String(request.path || request.url || '/').split('?')[0].split('#')[0]
  return normalizePathname(urlPath)
}

function getSlugAfterPrefix(pathname, prefix) {
  const normalizedPrefix = normalizePathname(prefix)
  const normalizedPathname = normalizePathname(pathname)

  if (!normalizedPathname.startsWith(`${normalizedPrefix}/`)) {
    return ''
  }

  return normalizedPathname.slice(normalizedPrefix.length + 1)
}

function sendSeoHtml(response, route, status = 200) {
  response.status(status)
  response.type('html')
  response.send(injectPrerenderHead(loadIndexShell(), route))
}

async function handleSiteSeoRequest(request, response, { serviceName, databaseId, mode }) {
  const pathname = getSeoRequestPathname(request)
  response.set('Cache-Control', PUBLIC_SEO_CACHE_CONTROL)
  response.set('X-Firestore-Database', databaseId)
  response.set('X-Site-Api-Variant', mode)
  response.set('X-Site-Seo-Service', serviceName)

  try {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.status(405).send('Method Not Allowed')
      return
    }

    if (pathname === '/robots.txt') {
      response.type('text/plain')
      response.send(buildRobotsTxt())
      return
    }

    if (pathname === '/sitemap.xml') {
      const [properties, charters, structuredPages] = await Promise.all([
        listPropertySummaries(),
        listCharters(),
        listPublishedStructuredPageContent(),
      ])
      response.type('application/xml')
      response.send(buildSitemap(createSeoRoutes({ properties, charters, structuredPages })))
      return
    }

    if (pathname === '/llms.txt') {
      const [properties, charters, structuredPages] = await Promise.all([
        listPropertySummaries(),
        listCharters(),
        listPublishedStructuredPageContent(),
      ])
      response.type('text/plain')
      response.send(buildLlmsTxt(createSeoRoutes({ properties, charters, structuredPages })))
      return
    }

    const propertySlug = getSlugAfterPrefix(pathname, '/rental-properties') || getSlugAfterPrefix(pathname, '/1bedroom')

    if (propertySlug) {
      const property = await getPropertyBySlug(propertySlug)

      if (!property) {
        sendSeoHtml(response, createNotFoundRoute(pathname), 404)
        return
      }

      sendSeoHtml(response, createPropertyRoute(property, pathname))
      return
    }

    const charterSlug = getSlugAfterPrefix(pathname, '/charter-boat-rentals')

    if (charterSlug) {
      const charter = await getCharterBySlug(charterSlug)

      if (!charter) {
        sendSeoHtml(response, createNotFoundRoute(pathname), 404)
        return
      }

      sendSeoHtml(response, createCharterRoute(charter, pathname))
      return
    }

    const structuredPages = await listPublishedStructuredPageContent()
    const structuredRouteByPath = new Map(createStructuredPageRoutes(structuredPages).map((route) => [route.path, route]))
    const structuredRoute = structuredRouteByPath.get(pathname)

    if (structuredRoute) {
      sendSeoHtml(response, structuredRoute)
      return
    }

    const staticRoute = createStaticRoutes().get(getCanonicalPath(pathname))

    if (staticRoute) {
      sendSeoHtml(response, staticRoute)
      return
    }

    sendSeoHtml(response, createNotFoundRoute(pathname), 404)
  } catch (error) {
    sendError(response, error, request.path)
  }
}

async function handleSiteApiRequest(request, response, { serviceName, databaseId, mode }) {
  const path = normalizeRequestPath(request.path)
  response.set('Cache-Control', 'no-store')
  response.set('X-Robots-Tag', 'noindex, nofollow')
  response.set('X-Firestore-Database', databaseId)
  response.set('X-Site-Api-Variant', mode)

  try {
    if (await handleLinksMediaRequest(request, response, path)) return
    if (await handleLinksDirectoryRequest(request, response, path)) return
    if (request.method === 'GET' && (path === '' || path === 'health')) {
      response.json({
        service: serviceName,
        status: 'ok',
        phase: publicSiteConfig.phase,
        databaseId,
        mode,
        startedAt,
        checkedAt: new Date().toISOString(),
      })
      return
    }

    if (request.method === 'GET' && path === 'site-config') {
      const structuredPages = await listStructuredPages()

      response.json({
        ...publicSiteConfig,
        apiVariant: mode,
        databaseId,
        structuredPageCount: structuredPages.length,
        checkedAt: new Date().toISOString(),
      })
      return
    }

    if (request.method === 'GET' && path === 'content/site-shell') {
      response.json(await getSiteShellContent())
      return
    }

    if (request.method === 'GET' && path === 'content/pages') {
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        pages: await listStructuredPages(),
        inventory: await listPageInventory(),
      })
      return
    }

    if (request.method === 'GET' && path.startsWith('content/pages/')) {
      const pageKey = path.replace(/^content\/pages\//, '')
      const page = await getStructuredPageContent(pageKey)

      if (!page) {
        response.status(404).json({
          error: 'not-found',
          message: 'Structured page content not found in siteApi',
          key: pageKey,
        })
        return
      }

      response.json(page)
      return
    }

    if (request.method === 'GET' && path === 'properties') {
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        groups: await listBedroomGroups(),
      })
      return
    }

    if (request.method === 'GET' && path === 'properties/catalog') {
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        properties: await listProperties(),
      })
      return
    }

    if (request.method === 'GET' && (path === 'properties/summary' || path === 'properties/summaries')) {
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        properties: await listPropertySummaries(),
      })
      return
    }

    if (request.method === 'GET' && path.startsWith('properties/')) {
      const slug = path.replace(/^properties\//, '')
      const property = await getPropertyBySlug(slug)

      if (!property) {
        response.status(404).json({
          error: 'not-found',
          message: 'Property not found in siteApi',
          slug,
        })
        return
      }

      response.json(property)
      return
    }

    if (request.method === 'GET' && path === 'calendar/availability') {
      const slug = String(request.query?.slug ?? '').trim()

      if (!slug) {
        response.status(400).json({
          error: 'invalid-request',
          message: 'A property slug is required to load calendar availability.',
        })
        return
      }

      const property = await getPropertyBySlug(slug)

      if (!property) {
        response.status(404).json({
          error: 'not-found',
          message: 'Property not found in siteApi',
          slug,
        })
        return
      }

      const availability = await getCalendarAvailability(property)

      sendAvailabilityJson(response, {
        checkedAt: new Date().toISOString(),
        slug,
        ...availability,
      })
      return
    }

    if (request.method === 'GET' && path === 'charters') {
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        charters: await listCharters(),
      })
      return
    }

    if (request.method === 'GET' && path.startsWith('charters/')) {
      const slug = path.replace(/^charters\//, '')
      const charter = await getCharterBySlug(slug)

      if (!charter) {
        response.status(404).json({
          error: 'not-found',
          message: 'Charter not found in siteApi',
          slug,
        })
        return
      }

      response.json(charter)
      return
    }

    if (request.method === 'POST' && path === 'contact/advertise') {
      const inquiry = await saveAdvertiseInquiry(request.body ?? {}, request)

      response.status(201).json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        inquiry,
      })
      return
    }

    if (request.method === 'POST' && path === 'contact/inquiry') {
      const inquiry = await saveAdvertiseInquiry({ source: 'page', ...request.body }, request)

      response.status(201).json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        inquiry,
      })
      return
    }

    if (request.method === 'GET' && path === 'likes/summary') {
      const summary = await getLikeSummary(
        {
          itemType: request.query?.itemType ?? '',
          itemId: request.query?.itemId ?? '',
          clientToken: request.query?.clientToken ?? '',
        },
        request,
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...summary,
      })
      return
    }

    if (request.method === 'POST' && path === 'likes/toggle') {
      const result = await toggleLike(
        {
          itemType: request.body?.itemType ?? '',
          itemId: request.body?.itemId ?? '',
          clientToken: request.body?.clientToken ?? '',
        },
        request,
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...result,
      })
      return
    }

    if (request.method === 'POST' && path === 'engagement/track') {
      const result = await recordEngagementEvent(
        {
          itemType: request.body?.itemType ?? '',
          itemId: request.body?.itemId ?? '',
          channel: request.body?.channel ?? '',
          action: request.body?.action ?? '',
        },
        request,
      )

      response.status(202).json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...result,
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/contact/advertise') {
      await requireAdminUser(request)
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        inquiries: await listAdvertiseInquiries(),
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/backups/status') {
      await requireOwnerUser(request)
      response.json({
        source: 'firestore-admin',
        checkedAt: new Date().toISOString(),
        ...(await getBackupWorkspaceStatus()),
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/backups/export') {
      const adminUser = await requireOwnerUser(request)
      const backup = await createManagedBackupExport(request.body ?? {}, adminUser)

      response.status(202).json({
        source: 'firestore-admin',
        checkedAt: new Date().toISOString(),
        ...backup,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/backups/clone') {
      const adminUser = await requireOwnerUser(request)
      const clone = await createStagingClone(request.body ?? {}, adminUser)

      response.status(202).json({
        source: 'firestore-admin',
        checkedAt: new Date().toISOString(),
        ...clone,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/backups/staging-preview') {
      const adminUser = await requireOwnerUser(request)
      const preview = await deployStagingPreview(adminUser)

      response.json({
        source: 'firebase-hosting',
        checkedAt: new Date().toISOString(),
        ...preview,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/backups/cutover') {
      const adminUser = await requireOwnerUser(request)
      const cutover = await switchPublicSiteTarget(request.body ?? {}, adminUser)

      response.json({
        source: 'firebase-hosting',
        checkedAt: new Date().toISOString(),
        ...cutover,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/backups/operations/status') {
      await requireOwnerUser(request)
      response.json({
        source: 'firestore-admin',
        checkedAt: new Date().toISOString(),
        operations: await getBackupOperationsStatus(request.body ?? {}),
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/properties') {
      const adminUser = await requireAdminUser(request)
      const savedProperty = await savePropertyRecord(
        request.body?.draft ?? {},
        request.body?.originalSlug ?? '',
        adminUser,
        request.body?.expectedUpdatedAt ?? null,
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        property: savedProperty,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/properties/delete') {
      const adminUser = await requireAdminUser(request)
      const result = await deletePropertyRecord(request.body?.originalSlug, adminUser, request.body?.expectedUpdatedAt)
      response.json({ source: 'firestore', deleted: result })
      return
    }

    if (request.method === 'POST' && path === 'admin/properties/publish') {
      const adminUser = await requireAdminUser(request)
      const publishedProperty = await publishPropertyRecord(
        request.body?.originalSlug ?? '',
        adminUser,
        request.body?.expectedUpdatedAt ?? null,
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        property: publishedProperty,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/properties/active') {
      const adminUser = await requireAdminUser(request)
      const property = await setPropertyActiveState(
        request.body?.originalSlug ?? '',
        request.body?.active !== false,
        adminUser,
        request.body?.expectedUpdatedAt ?? null,
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        property,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/properties/billing') {
      const adminUser = await requireAdminUser(request)
      const property = await setPropertyBillingInfo(request.body?.originalSlug ?? '', request.body?.billing ?? {}, adminUser)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        property,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/properties/client') {
      const adminUser = await requireAdminUser(request)
      const property = await setPropertyClientId(request.body?.originalSlug ?? '', request.body?.clientId ?? '', adminUser)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        property,
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/properties/catalog') {
      await requireAdminUser(request)
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        properties: await listAllProperties(),
      })
      return
    }

    if (request.method === 'GET' && path.startsWith('admin/properties/')) {
      await requireAdminUser(request)
      const slug = decodeURIComponent(path.replace(/^admin\/properties\//, ''))
      const property = await getAdminPropertyBySlug(slug)

      if (!property) {
        response.status(404).json({
          error: 'not-found',
          message: 'Property not found in admin catalog',
          slug,
        })
        return
      }

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        property,
      })
      return
    }

    if (request.method === 'DELETE' && path === 'admin/properties/overrides') {
      await requireOwnerUser(request)
      const result = await resetPropertyRecordsToSeed()
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        reset: result,
      })
      return
    }

    if (request.method === 'GET' && /^admin\/analytics\/properties\/[^/]+$/.test(path)) {
      await requireAdminUser(request)
      const slug = decodeURIComponent(path.replace(/^admin\/analytics\/properties\//, ''))
      const property = await getAdminPropertyBySlug(slug)

      if (!property) {
        response.status(404).json({
          error: 'not-found',
          message: 'Property not found in admin catalog',
          slug,
        })
        return
      }

      response.json({
        source: 'google-analytics',
        checkedAt: new Date().toISOString(),
        analytics: await getPropertyAnalyticsReport(
          property,
          {
            startDate: request.query?.startDate,
            endDate: request.query?.endDate,
          },
        ),
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/social/status') {
      await requireAdminUser(request)
      response.json({
        source: 'facebook-graph-api',
        checkedAt: new Date().toISOString(),
        status: getSocialConnectionStatus(),
      })
      return
    }

    if (request.method === 'GET' && /^admin\/social\/properties\/[^/]+\/summary$/.test(path)) {
      await requireAdminUser(request)
      const slug = decodeURIComponent(path.replace(/^admin\/social\/properties\//, '').replace(/\/summary$/, ''))
      const property = await getAdminPropertyBySlug(slug)

      if (!property) {
        response.status(404).json({
          error: 'not-found',
          message: 'Property not found in admin catalog',
          slug,
        })
        return
      }

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        summary: await getPropertySocialSummary({
          propertySlug: property.slug,
          property,
          startDate: request.query?.startDate,
          endDate: request.query?.endDate,
          includeHidden: request.query?.includeHidden === 'true',
        }),
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/social/video-uploads') {
      const adminUser = await requireAdminUser(request)
      const slug = String(request.body?.propertySlug ?? '').trim()
      const property = slug ? await getAdminPropertyBySlug(slug) : null
      if (!property) throw new HttpError(404, 'Property not found in admin catalog.')
      response.set('Cache-Control', 'no-store')
      response.json({ upload: await createSocialVideoUpload(request.body, adminUser, property, request.get('origin')) })
      return
    }

    if (request.method === 'POST' && path === 'admin/social/posts') {
      const adminUser = await requireAdminUser(request)
      const slug = String(request.body?.propertySlug ?? '').trim()
      const property = slug ? await getAdminPropertyBySlug(slug) : null

      if (!property) {
        throw new HttpError(404, 'Property not found in admin catalog.')
      }

      const post = await createSocialPost(request.body ?? {}, adminUser, property)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        post,
      })
      return
    }

    if (request.method === 'POST' && /^admin\/social\/posts\/[^/]+$/.test(path)) {
      const adminUser = await requireAdminUser(request)
      const postId = decodeURIComponent(path.replace(/^admin\/social\/posts\//, ''))

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        post: await updateSocialPost(postId, request.body ?? {}, adminUser),
      })
      return
    }

    if (request.method === 'POST' && /^admin\/social\/posts\/[^/]+\/hide$/.test(path)) {
      const adminUser = await requireAdminUser(request)
      const postId = decodeURIComponent(path.replace(/^admin\/social\/posts\//, '').replace(/\/hide$/, ''))

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        post: await setSocialPostHidden(postId, request.body?.hidden !== false, adminUser, {
          platforms: request.body?.platforms ?? [],
        }),
      })
      return
    }

    if (request.method === 'DELETE' && /^admin\/social\/posts\/[^/]+$/.test(path)) {
      const adminUser = await requireAdminUser(request)
      const postId = decodeURIComponent(path.replace(/^admin\/social\/posts\//, ''))

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        post: await deleteSocialPost(postId, adminUser, {
          platforms: request.body?.platforms ?? [],
        }),
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/social/external-posts/hide') {
      const adminUser = await requireAdminUser(request)
      const slug = String(request.body?.propertySlug ?? '').trim()
      const property = slug ? await getAdminPropertyBySlug(slug) : null

      if (!property) {
        throw new HttpError(404, 'Property not found in admin catalog.')
      }

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        post: await hideExternalSocialPost(
          {
            ...request.body,
            propertySlug: property.slug,
            propertyName: property.name || property.title || property.slug,
          },
          adminUser,
        ),
      })
      return
    }

    if (request.method === 'POST' && /^admin\/social\/posts\/[^/]+\/refresh-metrics$/.test(path)) {
      await requireAdminUser(request)
      const postId = decodeURIComponent(path.replace(/^admin\/social\/posts\//, '').replace(/\/refresh-metrics$/, ''))

      response.json({
        source: 'facebook-graph-api',
        checkedAt: new Date().toISOString(),
        post: await refreshSocialPostMetrics(postId),
      })
      return
    }

    if (request.method === 'POST' && /^admin\/social\/posts\/[^/]+\/retry$/.test(path)) {
      const adminUser = await requireAdminUser(request)
      const postId = decodeURIComponent(path.replace(/^admin\/social\/posts\//, '').replace(/\/retry$/, ''))
      const propertySlug = String(request.body?.propertySlug ?? '').trim()
      const property = propertySlug ? await getAdminPropertyBySlug(propertySlug) : null

      response.json({
        source: 'facebook-graph-api',
        checkedAt: new Date().toISOString(),
        post: await retrySocialPost(postId, adminUser, property),
      })
      return
    }

    if (request.method === 'GET' && /^admin\/social\/properties\/[^/]+\/facebook-posts$/.test(path)) {
      await requireAdminUser(request)
      const slug = decodeURIComponent(path.replace(/^admin\/social\/properties\//, '').replace(/\/facebook-posts$/, ''))
      const property = await getAdminPropertyBySlug(slug)

      if (!property) {
        response.status(404).json({
          error: 'not-found',
          message: 'Property not found in admin catalog',
          slug,
        })
        return
      }

      response.json({
        source: 'facebook-graph-api',
        checkedAt: new Date().toISOString(),
        result: await findFacebookPostsForProperty(property, {
          startDate: request.query?.startDate,
          endDate: request.query?.endDate,
        }),
      })
      return
    }

    if (request.method === 'GET' && /^admin\/social\/properties\/[^/]+\/posts$/.test(path)) {
      await requireAdminUser(request)
      const slug = decodeURIComponent(path.replace(/^admin\/social\/properties\//, '').replace(/\/posts$/, ''))
      const property = await getAdminPropertyBySlug(slug)

      if (!property) {
        response.status(404).json({
          error: 'not-found',
          message: 'Property not found in admin catalog',
          slug,
        })
        return
      }

      response.json({
        source: 'facebook-instagram-graph-api',
        checkedAt: new Date().toISOString(),
        result: await findSocialPostsForProperty(property, {
          startDate: request.query?.startDate,
          endDate: request.query?.endDate,
        }),
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/social/facebook-posts/lookup') {
      await requireAdminUser(request)

      response.json({
        source: 'facebook-graph-api',
        checkedAt: new Date().toISOString(),
        post: await lookupFacebookPostByUrl(request.body?.url ?? ''),
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/clients') {
      await requireAdminUser(request)
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        clients: await listClients(),
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/clients') {
      const adminUser = await requireAdminUser(request)
      const savedClient = await saveClient(
        request.body?.draft ?? {},
        request.body?.id ?? '',
        adminUser,
        request.body?.expectedUpdatedAt ?? null,
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        client: savedClient,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/clients/archive') {
      const adminUser = await requireAdminUser(request)
      await archiveClient(request.body?.id ?? '', adminUser)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/clients/import-from-properties') {
      const adminUser = await requireAdminUser(request)
      const result = await importClientsFromProperties(adminUser)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        import: result,
      })
      return
    }

    if (request.method === 'GET' && /^admin\/clients\/[^/]+\/payments$/.test(path)) {
      await requireAdminUser(request)
      const clientId = decodeURIComponent(path.split('/')[2])

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        payments: await listPaymentsForClient(clientId),
      })
      return
    }

    if (request.method === 'POST' && /^admin\/clients\/[^/]+\/payments$/.test(path)) {
      const adminUser = await requireAdminUser(request)
      const clientId = decodeURIComponent(path.split('/')[2])
      const payment = await recordPayment({ ...request.body, clientId }, adminUser)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        payment,
      })
      return
    }

    if (request.method === 'DELETE' && path === 'admin/clients/payments') {
      await requireAdminUser(request)
      await deletePayment(request.body?.id ?? '')

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
      })
      return
    }

    if (request.method === 'GET' && /^admin\/clients\/[^/]+\/invoices$/.test(path)) {
      await requireAdminUser(request)
      const clientId = decodeURIComponent(path.split('/')[2])
      const propertySlug = String(request.query?.propertySlug ?? '').trim()
      const invoices = await listInvoicesForClient(clientId, propertySlug)
      const propertySlugs = Array.from(
        new Set(
          invoices
            .flatMap((invoice) => (Array.isArray(invoice?.propertySlugs) ? invoice.propertySlugs : []))
            .map((slug) => String(slug ?? '').trim())
            .filter(Boolean),
        ),
      )
      const properties = propertySlugs.length > 0 ? await getAdminPropertiesBySlug(propertySlugs) : []
      const propertiesBySlug = new Map(
        properties
          .filter(Boolean)
          .map((property) => [String(property.slug ?? '').trim(), property])
          .filter(([slug]) => slug),
      )
      const invoicesWithAnalytics = await Promise.all(
        invoices.map((invoice) => {
          const invoiceProperties = (Array.isArray(invoice?.propertySlugs) ? invoice.propertySlugs : [])
            .map((slug) => propertiesBySlug.get(String(slug ?? '').trim()))
            .filter(Boolean)

          return ensureInvoiceAnalyticsSnapshots(invoice, invoiceProperties)
        }),
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        invoices: invoicesWithAnalytics,
      })
      return
    }

    if (request.method === 'POST' && /^admin\/clients\/[^/]+\/invoices$/.test(path)) {
      const adminUser = await requireAdminUser(request)
      const clientId = decodeURIComponent(path.split('/')[2])
      const client = await getClient(clientId)
      const propertySlugs = Array.isArray(request.body?.propertySlugs)
        ? Array.from(new Set(request.body.propertySlugs.map((slug) => String(slug ?? '').trim()).filter(Boolean)))
        : []
      const socialPostSnapshots = Array.isArray(request.body?.socialPostSnapshots) ? request.body.socialPostSnapshots : []
      const facebookPostSnapshots = Array.isArray(request.body?.facebookPostSnapshots) ? request.body.facebookPostSnapshots : []

      if (propertySlugs.length === 0) {
        throw new HttpError(400, 'Select at least one property for this invoice.')
      }

      const invoicePropertySlugs = new Set(propertySlugs)
      const invalidSocialSnapshot = [...socialPostSnapshots, ...facebookPostSnapshots]
        .find((snapshot) => !invoicePropertySlugs.has(String(snapshot?.propertySlug ?? '').trim()))
      const providedAnalyticsSnapshots = Array.isArray(request.body?.analyticsSnapshots)
        ? request.body.analyticsSnapshots
        : request.body?.analyticsSnapshots
          ? [request.body.analyticsSnapshots]
          : []
      const invalidAnalyticsSnapshot = providedAnalyticsSnapshots
        .find((snapshot) => !invoicePropertySlugs.has(String(snapshot?.propertySlug ?? '').trim()))

      if (invalidSocialSnapshot) {
        throw new HttpError(400, 'Social marketing snapshots must belong to a property on this invoice.')
      }

      if (invalidAnalyticsSnapshot) {
        throw new HttpError(400, 'Google Analytics snapshots must belong to a property on this invoice.')
      }

      const properties = await getAdminPropertiesBySlug(propertySlugs)

      for (let index = 0; index < properties.length; index += 1) {
        const property = properties[index]

        if (!property) {
          throw new HttpError(404, `Property not found: ${propertySlugs[index]}`)
        }

        if (String(property.clientId ?? '').trim() !== client.id) {
          throw new HttpError(400, `${property.name || property.slug} is not linked to this client.`)
        }
      }

      const analyticsDateRange = normalizeAnalyticsDateRange({
        startDate: request.body?.analyticsStartDate,
        endDate: request.body?.analyticsEndDate,
      })
      const capturedAt = new Date().toISOString()
      const providedAnalyticsBySlug = new Map(
        providedAnalyticsSnapshots
          .map((snapshot) => [String(snapshot?.propertySlug ?? '').trim(), snapshot])
          .filter(([slug]) => slug),
      )
      const fetchedAnalyticsReports = await Promise.all(
        properties.map((property) => {
          const providedSnapshot = providedAnalyticsBySlug.get(property.slug)

          return shouldUseProvidedAnalyticsSnapshot(providedSnapshot, property.slug, analyticsDateRange)
            ? null
            : getPropertyAnalyticsReport(property, analyticsDateRange)
        }),
      )
      const analyticsSnapshots = properties.map((property, index) => (
        shouldUseProvidedAnalyticsSnapshot(providedAnalyticsBySlug.get(property.slug), property.slug, analyticsDateRange) ? providedAnalyticsBySlug.get(property.slug) : {
          propertySlug: property.slug,
          propertyName: property.name,
          capturedAt,
          report: fetchedAnalyticsReports[index],
        }
      ))
      const engagementDateRange = resolveAnalyticsDateRangeToIsoDates(analyticsDateRange)
      const engagementReports = await Promise.all(
        properties.map((property) =>
          getPropertyEngagementSummary({
            itemType: 'property',
            itemId: property.slug,
            startDate: engagementDateRange.startDate,
            endDate: engagementDateRange.endDate,
          }),
        ),
      )
      const engagementSnapshots = properties.map((property, index) => ({
        propertySlug: property.slug,
        propertyName: property.name,
        capturedAt,
        report: engagementReports[index],
      }))
      const invoice = await createInvoice(
        {
          ...request.body,
          clientId,
          propertySlugs,
          analyticsSnapshots,
          engagementSnapshots,
        },
        adminUser,
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        invoice,
      })
      return
    }

    if (request.method === 'GET' && /^admin\/clients\/invoices\/[^/]+\/pdf$/.test(path)) {
      await requireAdminUser(request)
      const invoiceId = decodeURIComponent(path.split('/')[3])
      const pdf = await createInvoicePdfDownload(invoiceId)

      response
        .status(200)
        .set({
          'Cache-Control': 'no-store',
          'Content-Disposition': `attachment; filename="${pdf.filename}"`,
          'Content-Length': String(pdf.buffer.length),
          'Content-Type': pdf.contentType,
        })
        .send(pdf.buffer)
      return
    }

    if (request.method === 'POST' && /^admin\/clients\/invoices\/[^/]+\/email$/.test(path)) {
      await requireAdminUser(request)
      const invoiceId = decodeURIComponent(path.split('/')[3])
      const delivery = await emailInvoicePdf(invoiceId)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        delivery,
      })
      return
    }

    if (request.method === 'POST' && /^admin\/clients\/invoices\/[^/]+\/social-marketing\/refresh$/.test(path)) {
      await requireAdminUser(request)
      const invoiceId = decodeURIComponent(path.split('/')[3])
      const invoice = await getInvoice(invoiceId)
      const invoicePropertySlugs = new Set(
        Array.isArray(invoice.propertySlugs)
          ? invoice.propertySlugs.map((slug) => String(slug ?? '').trim()).filter(Boolean)
          : [],
      )
      const socialPostSnapshots = Array.isArray(request.body?.socialPostSnapshots) ? request.body.socialPostSnapshots : []
      const invalidSnapshot = socialPostSnapshots.find((snapshot) => !invoicePropertySlugs.has(String(snapshot?.propertySlug ?? '').trim()))

      if (invoicePropertySlugs.size === 0) {
        throw new HttpError(400, 'This invoice does not have a property to refresh.')
      }

      if (invalidSnapshot) {
        throw new HttpError(400, 'Social marketing snapshots must belong to a property on this invoice.')
      }

      const refreshedInvoice = await updateInvoiceSocialMarketing(invoiceId, {
        socialMarketingReport: request.body?.socialMarketingReport,
        socialPostSnapshots,
      })
      const postCount = socialPostSnapshots.reduce(
        (count, snapshot) => count + (Array.isArray(snapshot?.posts) ? snapshot.posts.length : 0),
        0,
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        invoice: refreshedInvoice,
        result: {
          status: 'ready',
          postCount,
        },
      })
      return
    }

    if (request.method === 'POST' && /^admin\/clients\/invoices\/[^/]+\/status$/.test(path)) {
      await requireAdminUser(request)
      const invoiceId = decodeURIComponent(path.split('/')[3])
      const invoice = await updateInvoiceStatus(invoiceId, request.body?.status ?? '')

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        invoice,
      })
      return
    }

    if (request.method === 'DELETE' && /^admin\/clients\/invoices\/[^/]+$/.test(path)) {
      await requireAdminUser(request)
      const invoiceId = decodeURIComponent(path.split('/')[3])
      await deleteInvoice(invoiceId)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
      })
      return
    }

    if (request.method === 'GET' && path.startsWith('admin/clients/')) {
      await requireAdminUser(request)
      const id = decodeURIComponent(path.replace(/^admin\/clients\//, ''))

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        client: await getClient(id),
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/charters') {
      const adminUser = await requireAdminUser(request)
      const savedCharter = await saveCharterRecord(
        request.body?.draft ?? {},
        request.body?.originalSlug ?? '',
        adminUser,
        request.body?.expectedUpdatedAt ?? null,
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        charter: savedCharter,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/charters/publish') {
      const adminUser = await requireAdminUser(request)
      const publishedCharter = await publishCharterRecord(
        request.body?.originalSlug ?? '',
        adminUser,
        request.body?.expectedUpdatedAt ?? null,
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        charter: publishedCharter,
      })
      return
    }

    const charterDeleteMatch = path.match(/^admin\/charters\/([^/]+)$/)

    if (request.method === 'DELETE' && charterDeleteMatch && charterDeleteMatch[1] !== 'overrides') {
      const adminUser = await requireAdminUser(request)
      const result = await deleteCharterRecord(
        decodeURIComponent(charterDeleteMatch[1]),
        adminUser,
        request.body?.expectedUpdatedAt ?? null,
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        deletion: result,
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/charters/catalog') {
      await requireAdminUser(request)
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        charters: await listAllCharters(),
      })
      return
    }

    if (request.method === 'DELETE' && path === 'admin/charters/overrides') {
      await requireOwnerUser(request)
      const result = await resetCharterRecordsToSeed()
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        reset: result,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/media/folders') {
      const adminUser = await requireAdminUser(request)
      const folder = await createMediaFolder(request.body?.parentPath ?? 'media', request.body?.folderName ?? '', adminUser)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        folder,
      })
      return
    }

    if (request.method === 'DELETE' && path === 'admin/media/folders') {
      const adminUser = await requireAdminUser(request)
      const result = await deleteMediaFolder(request.body?.folderPath ?? '', adminUser)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        result,
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/media/library') {
      await requireAdminUser(request)
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...(await listMediaLibrary()),
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/media/usage') {
      await requireAdminUser(request)
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...(await findMediaUsage(request.query?.mediaId ?? '')),
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/media/upload') {
      const adminUser = await requireAdminUser(request)
      const media = await uploadMediaAsset(request.body ?? {}, adminUser)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        media,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/media/library/delete') {
      await requireAdminUser(request)
      const media = await deleteMediaAssets(request.body?.mediaIds ?? [])

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        media,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/media/library/convert-avif') {
      const adminUser = await requireAdminUser(request)
      const result = await convertMediaAssetsToAvif(request.body?.mediaIds ?? [], adminUser)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        result,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/media/library/move') {
      const adminUser = await requireAdminUser(request)
      const result = await moveMediaAssets(request.body?.mediaIds ?? [], request.body?.folderPath ?? '', adminUser)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        result,
      })
      return
    }

    if (request.method === 'DELETE' && path.startsWith('admin/media/library/')) {
      await requireAdminUser(request)
      const mediaId = path.replace(/^admin\/media\/library\//, '')
      const media = await deleteMediaAsset(mediaId)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        media,
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/edit-locks') {
      await requireAdminUser(request)
      const status = await getLockStatus(request.query?.resourceType ?? '', request.query?.resourceId ?? '')

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...status,
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/edit-locks/list') {
      await requireAdminUser(request)
      const locks = await listLockStatuses(request.query?.resourceType ?? '')

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        locks,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/edit-locks/acquire') {
      const adminUser = await requireAdminUser(request)
      const result = await acquireLock(
        request.body?.resourceType ?? '',
        request.body?.resourceId ?? '',
        adminUser,
        request.body?.leaseId ?? '',
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...result,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/edit-locks/heartbeat') {
      const adminUser = await requireAdminUser(request)
      const result = await heartbeatLock(
        request.body?.resourceType ?? '',
        request.body?.resourceId ?? '',
        adminUser,
        request.body?.leaseId ?? '',
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...result,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/edit-locks/take-over') {
      const adminUser = await requireAdminUser(request)
      const result = await takeOverLock(
        request.body?.resourceType ?? '',
        request.body?.resourceId ?? '',
        adminUser,
        request.body?.leaseId ?? '',
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...result,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/edit-locks/release') {
      const adminUser = await requireAdminUser(request)
      const result = await releaseLock(
        request.body?.resourceType ?? '',
        request.body?.resourceId ?? '',
        adminUser,
        request.body?.leaseId ?? '',
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...result,
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/content/site-shell') {
      await requireAdminUser(request)
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...(await getAdminSiteShellContent()),
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/content/site-shell') {
      const adminUser = await requireAdminUser(request)
      const siteShell = await saveSiteShellContent(request.body?.draft ?? {}, adminUser, request.body?.expectedUpdatedAt ?? null)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...siteShell,
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/content/site-shell/publish') {
      const adminUser = await requireAdminUser(request)
      const siteShell = await publishSiteShellContent(adminUser, request.body?.expectedUpdatedAt ?? null)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...siteShell,
      })
      return
    }

    if (request.method === 'DELETE' && path === 'admin/content/site-shell') {
      const adminUser = await requireAdminUser(request)
      const siteShell = await resetSiteShellContentToSeed(adminUser)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...siteShell,
      })
      return
    }

    if (request.method === 'GET' && path === 'admin/content/pages') {
      await requireAdminUser(request)
      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        pages: await listAdminStructuredPages(),
        deletedPages: await listDeletedStructuredPages(),
        inventory: await listAdminPageInventory(),
      })
      return
    }

    const revisionListPageKey = matchAdminStructuredPageRevisionListPath(path)

    if (request.method === 'GET' && revisionListPageKey) {
      await requireAdminUser(request)
      const revisions = await listStructuredPageRevisions(revisionListPageKey, request.query?.limit)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        revisions,
      })
      return
    }

    const revisionDetailMatch = path.match(/^admin\/content\/pages\/([^/]+)\/revisions\/([^/]+)$/)

    if (request.method === 'GET' && revisionDetailMatch) {
      await requireAdminUser(request)
      const pageKey = decodeURIComponent(revisionDetailMatch[1])
      const revisionId = decodeURIComponent(revisionDetailMatch[2])
      const revision = await getStructuredPageRevision(pageKey, revisionId)

      if (!revision) {
        response.status(404).json({ error: 'not-found', message: 'Structured page revision was not found.' })
        return
      }

      response.json({ source: 'firestore', checkedAt: new Date().toISOString(), revision })
      return
    }

    const pageDocumentKey = matchAdminStructuredPageDocumentPath(path)

    if (request.method === 'GET' && pageDocumentKey) {
      await requireAdminUser(request)
      const page = await getAdminStructuredPageContent(pageDocumentKey)

      if (!page?.page) {
        response.status(404).json({
          error: 'not-found',
          message: 'Structured page draft not found in siteApi',
          key: pageDocumentKey,
        })
        return
      }

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...page,
      })
      return
    }

    const revisionRestoreMatch = path.match(/^admin\/content\/pages\/([^/]+)\/revisions\/([^/]+)\/restore$/)
    const deletedPageRestoreMatch = path.match(/^admin\/content\/pages\/([^/]+)\/restore-deleted$/)

    if (request.method === 'POST' && deletedPageRestoreMatch) {
      const adminUser = await requireAdminUser(request)
      const pageKey = decodeURIComponent(deletedPageRestoreMatch[1])
      const page = await restoreDeletedStructuredPage(pageKey, adminUser, request.body?.expectedUpdatedAt ?? null)

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...page,
      })
      return
    }

    if (request.method === 'POST' && revisionRestoreMatch) {
      const adminUser = await requireAdminUser(request)
      const pageKey = decodeURIComponent(revisionRestoreMatch[1])
      const revisionId = decodeURIComponent(revisionRestoreMatch[2])
      const page = await restoreStructuredPageRevision(
        pageKey,
        revisionId,
        adminUser,
        request.body?.expectedUpdatedAt ?? null,
        request.body?.editLeaseId ?? '',
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...page,
      })
      return
    }

    const publishPageKey = matchAdminStructuredPagePublishPath(path)

    if (request.method === 'POST' && publishPageKey) {
      const adminUser = await requireAdminUser(request)
      const page = await publishStructuredPageContent(
        publishPageKey,
        adminUser,
        request.body?.expectedUpdatedAt ?? null,
        request.body?.editLeaseId ?? '',
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...page,
      })
      return
    }

    if (request.method === 'POST' && pageDocumentKey) {
      const adminUser = await requireAdminUser(request)
      const page = await saveStructuredPageContent(
        pageDocumentKey,
        request.body?.draft ?? {},
        adminUser,
        request.body?.expectedUpdatedAt ?? null,
        request.body?.editLeaseId ?? '',
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...page,
      })
      return
    }

    if (request.method === 'DELETE' && pageDocumentKey) {
      const adminUser = await requireAdminUser(request)
      const page = await resetStructuredPageContentToSeed(
        pageDocumentKey,
        adminUser,
        request.body?.expectedUpdatedAt ?? null,
        request.body?.editLeaseId ?? '',
      )

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        ...(page ?? { page: null, publication: null }),
      })
      return
    }

    if (request.method === 'POST' && path === 'admin/seed-firestore') {
      await requireOwnerUser(request)
      const replace = request.body?.replace === true
      const [siteContent, properties, charters] = await Promise.all([
        seedSiteContentRecords({ replace, actor: 'admin-seed' }),
        seedPropertyRecords({ replace, actor: 'admin-seed' }),
        seedCharterRecords({ replace, actor: 'admin-seed' }),
      ])

      response.json({
        source: 'firestore',
        checkedAt: new Date().toISOString(),
        replace,
        siteContent,
        properties,
        charters,
      })
      return
    }

    response.status(404).json({
      error: 'not-found',
      message: 'Route not found in siteApi',
      path: request.path,
    })
  } catch (error) {
    sendError(response, error, request.path)
  }
}

function createSiteApiFunction({ serviceName, mode, resolveDatabaseId, functionOptions = SITE_API_FUNCTION_OPTIONS }) {
  return onRequest(functionOptions, async (request, response) => {
    let databaseId = ''

    try {
      databaseId = resolveDatabaseId()
    } catch (error) {
      sendError(response, error, request.path)
      return
    }

    return runWithRuntimeContext({ databaseId, mode }, async () => {
      const path = normalizeRequestPath(request.path)
      if (!needsContentMutationGate(path, request.method)) {
        return handleSiteApiRequest(request, response, { serviceName, databaseId, mode })
      }
      const sendJson = response.json.bind(response)
      let payload
      try {
        await requireAdminUser(request)
        // Finish releasing the operation lease before acknowledging the write.
        // Functions may suspend background work once a response has been sent.
        response.json = (value) => { payload = value; return response }
        await withContentMutationGate(path === 'admin/properties/delete', async () => {
          await assertNoDeletedPropertyImages(request.body)
          return handleSiteApiRequest(request, response, { serviceName, databaseId, mode })
        })
        response.json = sendJson
        if (payload !== undefined) return response.json(payload)
      } catch (error) {
        response.json = sendJson
        if (!response.headersSent) sendError(response, error, request.path)
      }
    })
  })
}

function createSiteSeoFunction({ serviceName, mode, resolveDatabaseId }) {
  return onRequest(SITE_SEO_FUNCTION_OPTIONS, async (request, response) => {
    let databaseId = ''

    try {
      databaseId = resolveDatabaseId()
    } catch (error) {
      sendError(response, error, request.path)
      return
    }

    return runWithRuntimeContext({ databaseId, mode }, async () =>
      handleSiteSeoRequest(request, response, { serviceName, databaseId, mode }),
    )
  })
}

function resolveStagingDatabaseId() {
  const stagingDatabaseId = getStagingFirestoreDatabaseId()

  if (isDefaultFirestoreDatabaseId(stagingDatabaseId)) {
    throw new Error(
      'siteApiStaging requires FIRESTORE_STAGING_DATABASE_ID to be set to a non-default cloned Firestore database.',
    )
  }

  return stagingDatabaseId
}

exports.siteApi = createSiteApiFunction({
  serviceName: 'siteApi',
  mode: 'live',
  resolveDatabaseId: () => getLiveFirestoreDatabaseId(),
})

// Same request handler as siteApi, deployed as its own Cloud Function so only the
// social-media routes it actually serves (see the Hosting rewrite for /api/admin/social/**)
// require the Facebook secret to be provisioned - the rest of the API stays deployable
// without it.
exports.siteApiSocial = createSiteApiFunction({
  serviceName: 'siteApiSocial',
  mode: 'live',
  resolveDatabaseId: () => getLiveFirestoreDatabaseId(),
  functionOptions: SOCIAL_API_FUNCTION_OPTIONS,
})

exports.siteSeo = createSiteSeoFunction({
  serviceName: 'siteSeo',
  mode: 'live',
  resolveDatabaseId: () => getLiveFirestoreDatabaseId(),
})

exports.siteApiStaging = createSiteApiFunction({
  serviceName: 'siteApiStaging',
  mode: 'staging',
  resolveDatabaseId: resolveStagingDatabaseId,
})

exports.siteApiSocialStaging = createSiteApiFunction({
  serviceName: 'siteApiSocialStaging',
  mode: 'staging',
  resolveDatabaseId: resolveStagingDatabaseId,
  functionOptions: SOCIAL_API_FUNCTION_OPTIONS,
})
