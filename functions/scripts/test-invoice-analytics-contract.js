const assert = require('node:assert/strict')
const { normalizeAnalyticsDateRange, resolveAnalyticsDateRangeToIsoDates, _test: analyticsTest } = require('../src/analyticsRepository')
const { _test: invoiceTest } = require('../src/invoiceRepository')
const { createInvoicePdfBuffer, getInvoicePdfFilename, _test: invoicePdfTest } = require('../src/invoicePdf')
const { _test: invoiceDeliveryTest } = require('../src/invoiceDeliveryRepository')
const propertyCatalog = require('../src/generated/livePropertyCatalog.json')
const { normalizeItemId: normalizeTrackableItemId } = require('../src/trackableItem')

function assertHttpError(callback, expectedMessage) {
  assert.throws(callback, (error) => error?.status === 400 && error.message === expectedMessage)
}

assert.deepEqual(normalizeAnalyticsDateRange(), { startDate: '30daysAgo', endDate: 'today' })
assert.deepEqual(
  normalizeAnalyticsDateRange({ startDate: '30daysAgo', endDate: 'today' }),
  { startDate: '30daysAgo', endDate: 'today' },
)
assert.deepEqual(
  normalizeAnalyticsDateRange({ startDate: '2026-01-01', endDate: '2026-12-31' }),
  { startDate: '2026-01-01', endDate: '2026-12-31' },
)
assertHttpError(
  () => normalizeAnalyticsDateRange({ startDate: '2026-02-30', endDate: '2026-03-01' }),
  'Analytics start and end dates must both be valid dates (YYYY-MM-DD).',
)
assertHttpError(
  () => normalizeAnalyticsDateRange({ startDate: '2026-03-02', endDate: '2026-03-01' }),
  'Analytics start date must be on or before the end date.',
)
assertHttpError(
  () => normalizeAnalyticsDateRange({ startDate: '2025-01-01', endDate: '2026-01-02' }),
  'Analytics date range must be 366 days or fewer.',
)

const originalAnalyticsPropertyEnv = {
  GOOGLE_ANALYTICS_PROPERTY_IDS: process.env.GOOGLE_ANALYTICS_PROPERTY_IDS,
  GOOGLE_ANALYTICS_PROPERTY_ID: process.env.GOOGLE_ANALYTICS_PROPERTY_ID,
  GA4_PROPERTY_ID: process.env.GA4_PROPERTY_ID,
  FIREBASE_ANALYTICS_PROPERTY_ID: process.env.FIREBASE_ANALYTICS_PROPERTY_ID,
}
process.env.GOOGLE_ANALYTICS_PROPERTY_IDS = 'properties/111, 222'
process.env.GOOGLE_ANALYTICS_PROPERTY_ID = '222'
process.env.GA4_PROPERTY_ID = 'properties/333'
process.env.FIREBASE_ANALYTICS_PROPERTY_ID = ''
assert.deepEqual(analyticsTest.getAnalyticsPropertyIds(), ['111', '222', '333'])
Object.entries(originalAnalyticsPropertyEnv).forEach(([key, value]) => {
  if (value === undefined) {
    delete process.env[key]
  } else {
    process.env[key] = value
  }
})

const mergedAnalyticsReport = analyticsTest.mergeAnalyticsPropertyReports(
  [
    {
      propertyId: '111',
      metrics: { views: 5, activeUsers: 3, sessions: 2, engagementRate: 0.5, averageSessionDuration: 10 },
      daily: [{ date: '20250102', views: 5, activeUsers: 3 }],
      sources: [{ sourceMedium: 'google / organic', sessions: 2 }],
    },
    {
      propertyId: '222',
      metrics: { views: 7, activeUsers: 4, sessions: 3, engagementRate: 0.8, averageSessionDuration: 20 },
      daily: [
        { date: '20250102', views: 2, activeUsers: 1 },
        { date: '20250103', views: 5, activeUsers: 3 },
      ],
      sources: [
        { sourceMedium: 'google / organic', sessions: 1 },
        { sourceMedium: 'direct / none', sessions: 2 },
      ],
    },
  ],
  { startDate: '2025-01-01', endDate: '2025-01-04' },
)
assert.equal(mergedAnalyticsReport.metrics.views, 12)
assert.equal(mergedAnalyticsReport.metrics.activeUsers, 7)
assert.equal(mergedAnalyticsReport.metrics.sessions, 5)
assert.equal(Math.round(mergedAnalyticsReport.metrics.engagementRate * 100), 68)
assert.equal(mergedAnalyticsReport.metrics.averageSessionDuration, 16)
assert.deepEqual(mergedAnalyticsReport.daily, [
  { date: '20250102', views: 7, activeUsers: 4 },
  { date: '20250103', views: 5, activeUsers: 3 },
])
assert.deepEqual(mergedAnalyticsReport.sources, [
  { sourceMedium: 'google / organic', sessions: 3 },
  { sourceMedium: 'direct / none', sessions: 2 },
])
assert.deepEqual(mergedAnalyticsReport.dataPropertyIds, ['111', '222'])
assert.deepEqual(mergedAnalyticsReport.dataAvailability, {
  status: 'partial',
  hasData: true,
  requestedStartDate: '2025-01-01',
  requestedEndDate: '2025-01-04',
  dataStartDate: '2025-01-02',
  dataEndDate: '2025-01-03',
  message: 'Google Analytics has matching activity for only part of the requested invoice period.',
})

const normalizedDraft = invoiceTest.normalizeInvoiceDraft({
  clientId: 'client-1',
  propertySlugs: ['villa-one', 'villa-one'],
  issueDate: '2026-08-31',
  dueDate: '2026-09-30',
  serviceStartDate: '2026-09-01',
  serviceEndDate: '2027-08-31',
  analyticsStartDate: '2026-08-01',
  analyticsEndDate: '2026-08-31',
  lineItems: [{ description: 'Annual listing', amount: '$500.00' }],
  notes: 'Thank you.',
  socialMarketingReport: {
    dateLabel: 'Marketing Dates TBD',
    views: 'N/A',
    viewers: 'N/A',
    clicks: 'N/A',
    likes: '49',
    comments: '8',
    shares: '3',
    facebook: {
      views: '100',
      clicks: '4',
      likes: '42',
      comments: '5',
      shares: '3',
    },
    instagram: {
      views: '25',
      likes: '7',
      comments: '3',
    },
  },
  analyticsSnapshots: [
    {
      propertySlug: 'villa-one',
      propertyName: 'Villa One',
      capturedAt: '2026-08-31T12:00:00.000Z',
      report: {
        status: 'ready',
        dateRange: { startDate: '2026-08-01', endDate: '2026-08-31' },
        pagePaths: ['/rental-properties/villa-one'],
        metrics: {
          views: '125',
          activeUsers: '80',
          sessions: '90',
          engagementRate: '0.72',
          averageSessionDuration: '82.5',
        },
        sources: [{ sourceMedium: 'google / organic', sessions: '50' }],
      },
    },
  ],
  facebookPostSnapshots: [
    {
      propertySlug: 'villa-one',
      propertyName: 'Villa One',
      posts: [
        {
          externalId: '155976689882_1234567890123456',
          message: 'Check out Villa One, freshly renovated for the season!',
          permalinkUrl: 'https://www.facebook.com/155976689882/posts/1234567890123456',
          createdTime: '2026-08-15T14:32:10+0000',
          likes: '42',
          comments: '5',
          shares: '3',
        },
        {
          // A post with no externalId isn't a real match/lookup result - drop it
          // rather than store a post nobody can trace back to Facebook.
          message: 'Missing an external id',
        },
      ],
    },
  ],
  socialPostSnapshots: [
    {
      propertySlug: 'villa-one',
      propertyName: 'Villa One',
      posts: [
        {
          platform: 'instagram',
          externalId: '17895695668004550',
          message: 'Villa One from the pool deck.',
          permalinkUrl: 'https://www.instagram.com/p/example/',
          createdTime: '2026-08-16T14:32:10+0000',
          mediaType: 'IMAGE',
          likes: '7',
          comments: '3',
        },
      ],
    },
  ],
})

assert.deepEqual(normalizedDraft.propertySlugs, ['villa-one'])
assert.equal(normalizedDraft.serviceStartDate, '2026-09-01')
assert.equal(normalizedDraft.serviceEndDate, '2027-08-31')
assert.equal(normalizedDraft.analyticsStartDate, '2026-08-01')
assert.equal(normalizedDraft.analyticsEndDate, '2026-08-31')
assert.equal(normalizedDraft.analyticsSnapshots[0].metrics.views, 125)
assert.equal(normalizedDraft.analyticsSnapshots[0].sources[0].sessions, 50)
assert.equal(normalizedDraft.analyticsSnapshots[0].status, 'ready')
assert.equal(normalizedDraft.facebookPostSnapshots.length, 1)
assert.equal(normalizedDraft.facebookPostSnapshots[0].posts.length, 1)
assert.equal(normalizedDraft.facebookPostSnapshots[0].posts[0].likes, 42)
assert.equal(normalizedDraft.facebookPostSnapshots[0].posts[0].comments, 5)
assert.equal(normalizedDraft.facebookPostSnapshots[0].posts[0].shares, 3)
assert.equal(normalizedDraft.socialPostSnapshots.length, 1)
assert.equal(normalizedDraft.socialPostSnapshots[0].posts[0].platform, 'instagram')
assert.equal(normalizedDraft.socialPostSnapshots[0].posts[0].likes, 7)
assert.equal(normalizedDraft.socialMarketingReport.dateLabel, 'Marketing Dates TBD')
assert.equal(normalizedDraft.socialMarketingReport.views, 'N/A')
assert.equal(normalizedDraft.socialMarketingReport.viewers, 'N/A')
assert.equal(normalizedDraft.socialMarketingReport.clicks, 'N/A')
assert.equal(normalizedDraft.socialMarketingReport.likes, '49')
assert.equal(normalizedDraft.socialMarketingReport.comments, '8')
assert.equal(normalizedDraft.socialMarketingReport.shares, '3')
assert.equal(normalizedDraft.socialMarketingReport.facebook.views, '100')
assert.equal(normalizedDraft.socialMarketingReport.facebook.clicks, '4')
assert.equal(normalizedDraft.socialMarketingReport.facebook.likes, '42')
assert.equal(normalizedDraft.socialMarketingReport.facebook.comments, '5')
assert.equal(normalizedDraft.socialMarketingReport.facebook.shares, '3')
assert.equal(normalizedDraft.socialMarketingReport.instagram.views, '25')
assert.equal(normalizedDraft.socialMarketingReport.instagram.clicks, 'N/A')
assert.equal(normalizedDraft.socialMarketingReport.instagram.likes, '7')
assert.equal(normalizedDraft.socialMarketingReport.instagram.comments, '3')
assert.equal(normalizedDraft.socialMarketingReport.instagram.shares, 'N/A')

assertHttpError(
  () => invoiceTest.normalizeInvoiceDraft({
    clientId: 'client-1',
    propertySlugs: [],
    issueDate: '2026-08-31',
    lineItems: [{ description: 'Listing', amount: '500' }],
  }),
  'Select at least one property for this invoice.',
)
assertHttpError(
  () => invoiceTest.normalizeInvoiceDraft({
    clientId: 'client-1',
    propertySlugs: ['villa-one'],
    issueDate: '2026-08-31',
    dueDate: '2026-08-30',
    lineItems: [{ description: 'Listing', amount: '500' }],
  }),
  'Due date must be on or after the issue date.',
)

// A non-numeric amount must be rejected rather than silently totaling to $0.
assertHttpError(
  () => invoiceTest.normalizeInvoiceDraft({
    clientId: 'client-1',
    propertySlugs: ['villa-one'],
    issueDate: '2026-08-31',
    lineItems: [{ description: 'Listing', amount: 'abc' }],
  }),
  'Line item amount must be a valid number.',
)
// The default GA-relative date range ('30daysAgo'/'today') must resolve to real
// calendar dates for non-GA consumers (e.g. the engagement summary), not pass through.
const resolvedDefaultRange = resolveAnalyticsDateRangeToIsoDates(normalizeAnalyticsDateRange())
assert.match(resolvedDefaultRange.startDate, /^\d{4}-\d{2}-\d{2}$/)
assert.match(resolvedDefaultRange.endDate, /^\d{4}-\d{2}-\d{2}$/)
assert.deepEqual(
  resolveAnalyticsDateRangeToIsoDates({ startDate: '2026-08-01', endDate: '2026-08-31' }),
  { startDate: '2026-08-01', endDate: '2026-08-31' },
)
const palladioPagePathCandidates = analyticsTest.getPropertyPagePathCandidates({
  slug: 'palladio%E2%80%99s-view',
  path: '/rental-properties/palladio%E2%80%99s-view',
  name: 'Palladio\u2019s View',
  pageTitle: 'Palladio\u2019s View | St. John Vacation Rental | St. John House Rentals',
})
assert.ok(palladioPagePathCandidates.includes('/rental-properties/palladio%E2%80%99s-view'))
assert.ok(palladioPagePathCandidates.includes('/rental-properties/palladio%E2%80%99s-view/'))
assert.ok(palladioPagePathCandidates.includes('/rental-properties/palladio%E2%80%99s-view.html'))
assert.ok(palladioPagePathCandidates.includes('/rental-properties/palladio\u2019s-view'))
assert.ok(palladioPagePathCandidates.includes('/rental-properties/palladio\u2019s-view/'))
assert.ok(palladioPagePathCandidates.includes('/rental-properties/palladio\u2019s-view.html'))
assert.ok(palladioPagePathCandidates.includes("/rental-properties/palladio's-view"))
assert.ok(palladioPagePathCandidates.includes('/rental-properties/palladios-view'))
assert.ok(palladioPagePathCandidates.includes('/rental-properties/palladio-s-view'))
assert.ok(palladioPagePathCandidates.includes('/rental-properties/palladio-e2-80-99s-view'))
assert.ok(palladioPagePathCandidates.includes('/rental-properties/palladio-e2-80-99s-view.html'))
assert.ok(palladioPagePathCandidates.includes('/rental-properties/palladio-s-view.html'))
assert.ok(palladioPagePathCandidates.includes('/1bedroom/palladio%E2%80%99s-view/'))
assert.ok(analyticsTest.getPropertyTitleCandidates({
  name: 'Palladio\u2019s View',
  pageTitle: 'Palladio\u2019s View | St. John Vacation Rental | St. John House Rentals',
}).includes('Palladio\u2019s View'))
const generatedPropertyAnalyticsLookups = (propertyCatalog.properties || []).map((property) => ({
  property,
  pagePathCount: analyticsTest.getPropertyPagePathCandidates(property).length,
  pageTitleCount: analyticsTest.getPropertyTitleCandidates(property).length,
}))
const propertiesMissingAnalyticsLookups = generatedPropertyAnalyticsLookups.filter(
  ({ pagePathCount, pageTitleCount }) => pagePathCount + pageTitleCount === 0,
)
const propertiesWithOversizedAnalyticsLookups = generatedPropertyAnalyticsLookups.filter(
  ({ pagePathCount, pageTitleCount }) => pagePathCount + pageTitleCount > 50,
)
assert.deepEqual(propertiesMissingAnalyticsLookups.map(({ property }) => property.name), [])
assert.deepEqual(propertiesWithOversizedAnalyticsLookups.map(({ property }) => property.name), [])
assert.equal(normalizeTrackableItemId('palladio%E2%80%99s-view'), 'palladio%E2%80%99s-view')
assert.equal(normalizeTrackableItemId('palladio\u2019s-view'), 'palladio\u2019s-view')
assertHttpError(
  () => normalizeTrackableItemId('rental-properties/palladio%E2%80%99s-view'),
  'A valid item id is required.',
)
assertHttpError(
  () => normalizeTrackableItemId('palladio%ZZs-view'),
  'A valid item id is required.',
)

const rehydratedInvoice = invoiceTest.normalizeStoredInvoiceRecord('invoice-1', {
  invoiceNumber: 'STJHR-2026-002',
  clientId: 'client-1',
  propertySlugs: ['villa-one'],
  lineItems: [{ description: 'Listing', amount: '500' }],
  issueDate: '2026-08-31',
  socialMarketingReport: {
    dateLabel: '',
    views: '100',
    viewers: '',
    clicks: null,
    likes: '12',
    comments: '',
    shares: null,
  },
  facebookPostSnapshots: [
    {
      propertySlug: 'villa-one',
      propertyName: 'Villa One',
      posts: [{ externalId: '155976689882_1234567890123456', likes: 1 }],
    },
  ],
})
assert.equal(rehydratedInvoice.socialMarketingReport.dateLabel, 'Marketing Dates TBD')
assert.equal(rehydratedInvoice.socialMarketingReport.views, '100')
assert.equal(rehydratedInvoice.socialMarketingReport.viewers, 'N/A')
assert.equal(rehydratedInvoice.socialMarketingReport.clicks, 'N/A')
assert.equal(rehydratedInvoice.socialMarketingReport.likes, '12')
assert.equal(rehydratedInvoice.socialMarketingReport.comments, 'N/A')
assert.equal(rehydratedInvoice.socialMarketingReport.shares, 'N/A')
assert.equal(rehydratedInvoice.socialPostSnapshots[0].posts[0].platform, 'facebook')
assert.equal(
  invoicePdfTest.getInvoiceSnapshotForProperty([
    { propertySlug: 'villa-one', metrics: { views: 10 } },
    { propertySlug: 'villa-two', metrics: { views: 20 } },
  ], 'villa-two').metrics.views,
  20,
)
assert.equal(
  invoicePdfTest.getInvoiceSnapshotForProperty([
    { propertySlug: 'villa-one', metrics: { views: 10 } },
    { propertySlug: 'villa-two', metrics: { views: 20 } },
  ], 'missing-villa'),
  null,
)
assert.equal(
  invoicePdfTest.getInvoiceSnapshotForProperty([{ propertySlug: 'legacy-single', metrics: { views: 7 } }], 'missing-villa').metrics.views,
  7,
)
assert.equal(
  invoicePdfTest.getServicePeriod({}, { subscriptionStartAt: '2025-06-01', renewalDueAt: '2026-06-01' }),
  '6-2026\nthrough\n5-2027',
)
assert.equal(
  invoicePdfTest.getServicePeriod({ analyticsStartDate: '2027-06-01', analyticsEndDate: '2028-05-31' }, { renewalDueAt: '2026-06-01' }),
  '6-2027\nthrough\n5-2028',
)
assert.equal(
  invoicePdfTest.getServicePeriod(
    {
      serviceStartDate: '2026-06-01',
      serviceEndDate: '2027-05-31',
      analyticsStartDate: '2025-06-01',
      analyticsEndDate: '2026-05-31',
    },
    { renewalDueAt: '2026-06-01' },
  ),
  '6-2026\nthrough\n5-2027',
)
assert.equal(invoicePdfTest.getInvoiceTableStartY(196, 276, 226), 292)
assert.equal(invoicePdfTest.getInvoiceTableStartY(196, 220, 226), 262)
assert.equal(invoicePdfTest.formatInvoiceStatNumber(0), 'N/A')
assert.equal(invoicePdfTest.formatInvoiceStatNumber(null), 'N/A')
assert.equal(invoicePdfTest.formatInvoiceStatNumber(7455), '7,455')
assert.equal(invoicePdfTest.formatInvoiceStatNumber(0, { zeroIsAvailable: true }), '0')
assert.equal(invoicePdfTest.formatInvoiceStatNumber(null, { zeroIsAvailable: true }), 'N/A')
assert.equal(invoicePdfTest.formatInvoiceStatNumber('', { zeroIsAvailable: true }), 'N/A')
assert.equal(invoicePdfTest.formatInvoiceStatNumber(undefined, { zeroIsAvailable: true }), 'N/A')
assert.equal(invoicePdfTest.hasPositiveInvoiceStatNumber(0), false)
assert.equal(invoicePdfTest.hasPositiveInvoiceStatNumber(null), false)
assert.equal(invoicePdfTest.hasPositiveInvoiceStatNumber(1), true)
assert.equal(invoicePdfTest.formatInvoiceStatPercent(0), 'N/A')
assert.equal(invoicePdfTest.formatInvoiceStatPercent(0.123), '12.3%')
assert.equal(invoicePdfTest.formatInvoiceStatValue('0'), 'N/A')
assert.equal(invoicePdfTest.formatInvoiceStatValue('7,455'), '7,455')
assert.deepEqual(
  invoiceDeliveryTest.getMissingSnapshotProperties(
    { propertySlugs: ['villa-one', 'villa-two'], analyticsSnapshots: [{ propertySlug: 'villa-one' }] },
    [{ slug: 'villa-one' }, { slug: 'villa-two' }, { slug: 'villa-three' }],
    'analyticsSnapshots',
  ).map((property) => property.slug),
  ['villa-two'],
)
assert.deepEqual(
  invoiceDeliveryTest.createAnalyticsSnapshot(
    { slug: 'villa-two', name: 'Villa Two' },
    {
      status: 'ready',
      dateRange: { startDate: '2025-04-01', endDate: '2026-03-31' },
      pageTitles: ['Villa Two'],
      dataAvailability: {
        status: 'full',
        hasData: true,
        requestedStartDate: '2025-04-01',
        requestedEndDate: '2026-03-31',
        dataStartDate: '2025-04-01',
        dataEndDate: '2026-03-31',
        message: '',
      },
      metrics: { views: 7455, activeUsers: 5908, sessions: 6120, engagementRate: 0.61 },
      daily: [{ date: '20250401', views: 20, activeUsers: 10 }],
      sources: [{ sourceMedium: 'google / organic', sessions: 210 }],
    },
    '2026-09-18T20:00:00.000Z',
  ),
  {
    propertySlug: 'villa-two',
    propertyName: 'Villa Two',
    capturedAt: '2026-09-18T20:00:00.000Z',
    status: 'ready',
    message: '',
    dateRange: { startDate: '2025-04-01', endDate: '2026-03-31' },
    pagePaths: [],
    pageTitles: ['Villa Two'],
    dataAvailability: {
      status: 'full',
      hasData: true,
      requestedStartDate: '2025-04-01',
      requestedEndDate: '2026-03-31',
      dataStartDate: '2025-04-01',
      dataEndDate: '2026-03-31',
      message: '',
    },
    metrics: { views: 7455, activeUsers: 5908, sessions: 6120, engagementRate: 0.61 },
    daily: [{ date: '20250401', views: 20, activeUsers: 10 }],
    sources: [{ sourceMedium: 'google / organic', sessions: 210 }],
  },
)
assert.deepEqual(
  invoicePdfTest.getInvoiceAnalyticsPresentation(
    { serviceStartDate: '2026-04-01' },
    { subscriptionStartAt: '2025-04-01' },
    { status: 'ready', metrics: { views: 10, activeUsers: 3, sessions: 4 }, dataAvailability: { status: 'full' } },
  ),
  { show: true, note: '' },
)
assert.deepEqual(
  invoicePdfTest.getInvoiceAnalyticsPresentation(
    { serviceStartDate: '2026-04-01' },
    { subscriptionStartAt: '2025-04-01' },
    {
      status: 'ready',
      metrics: { views: 10, activeUsers: 3, sessions: 4 },
      dataAvailability: { status: 'partial', dataStartDate: '2025-06-01', dataEndDate: '2025-09-30' },
    },
  ),
  { show: true, note: 'Google Analytics data available for 1 June 2025 - 30 September 2025.' },
)
assert.deepEqual(
  invoicePdfTest.getInvoiceAnalyticsPresentation(
    { serviceStartDate: '2026-04-01' },
    { subscriptionStartAt: '2025-04-01' },
    { status: 'ready', metrics: { views: 0, activeUsers: 0, sessions: 0 }, dataAvailability: { status: 'none' } },
  ),
  { show: false, note: '' },
)
assert.deepEqual(
  invoicePdfTest.getInvoiceAnalyticsPresentation(
    { serviceStartDate: '2025-04-01' },
    { subscriptionStartAt: '2025-04-01' },
    { status: 'ready', metrics: { views: 10, activeUsers: 3, sessions: 4 }, dataAvailability: { status: 'full' } },
  ),
  { show: false, note: '' },
)
assert.equal(
  invoiceDeliveryTest.snapshotMatchesDateRange(
    { dateRange: { startDate: '2025-04-01', endDate: '2026-03-31' } },
    { startDate: '2025-04-01', endDate: '2026-03-31' },
  ),
  true,
)
assert.equal(
  invoiceDeliveryTest.snapshotMatchesDateRange(
    { dateRange: { startDate: '30daysAgo', endDate: 'today' } },
    { startDate: '2025-04-01', endDate: '2026-03-31' },
  ),
  false,
)
assert.equal(invoiceDeliveryTest.hasPositiveAnalyticsSnapshotMetrics({ metrics: { views: 0, activeUsers: 0, sessions: 0 } }), false)
assert.equal(invoiceDeliveryTest.hasPositiveAnalyticsSnapshotMetrics({ metrics: { views: 1, activeUsers: 0, sessions: 0 } }), true)
assert.deepEqual(
  invoiceDeliveryTest.getAnalyticsPropertiesToRefresh(
    {
      propertySlugs: ['fresh-villa', 'zero-villa', 'wrong-date-villa', 'missing-villa'],
      analyticsSnapshots: [
        {
          propertySlug: 'fresh-villa',
          dateRange: { startDate: '2025-04-01', endDate: '2026-03-31' },
          metrics: { views: 1, activeUsers: 1, sessions: 1 },
        },
        {
          propertySlug: 'zero-villa',
          dateRange: { startDate: '2025-04-01', endDate: '2026-03-31' },
          metrics: { views: 0, activeUsers: 0, sessions: 0 },
        },
        {
          propertySlug: 'wrong-date-villa',
          dateRange: { startDate: '30daysAgo', endDate: 'today' },
          metrics: { views: 10, activeUsers: 8, sessions: 9 },
        },
      ],
    },
    [{ slug: 'fresh-villa' }, { slug: 'zero-villa' }, { slug: 'wrong-date-villa' }, { slug: 'missing-villa' }],
    { startDate: '2025-04-01', endDate: '2026-03-31' },
  ).map((property) => property.slug),
  ['zero-villa', 'wrong-date-villa', 'missing-villa'],
)
assert.deepEqual(
  invoiceDeliveryTest.mergeSnapshotsByProperty(
    [
      { propertySlug: 'villa-one', metrics: { views: 0 } },
      { propertySlug: 'villa-two', metrics: { views: 2 } },
    ],
    [{ propertySlug: 'villa-one', metrics: { views: 10 } }],
  ),
  [
    { propertySlug: 'villa-one', metrics: { views: 10 } },
    { propertySlug: 'villa-two', metrics: { views: 2 } },
  ],
)
const separatedPlatformRows = invoicePdfTest.getSocialMarketingPlatformRows(null, {
  posts: [
    { platform: 'facebook', views: 10, viewers: 8, clicks: 2, likes: 3, comments: 1, shares: 1 },
    { platform: 'instagram', views: 25, likes: 7, comments: 4 },
  ],
})
assert.deepEqual(separatedPlatformRows, [
  { platform: 'Facebook', postCount: 1, views: '10', viewers: '8', clicks: '2', likes: '3', comments: '1', shares: '1' },
])
assert.deepEqual(
  invoicePdfTest.getSocialMarketingPlatformRows(null, {
    posts: [
      { platform: 'facebook', views: 10, viewers: 8, clicks: 2, likes: 3, comments: 1, shares: 1 },
    ],
  }),
  [
    { platform: 'Facebook', postCount: 1, views: '10', viewers: '8', clicks: '2', likes: '3', comments: '1', shares: '1' },
  ],
)
assert.deepEqual(
  invoicePdfTest.getSocialMarketingPlatformRows(
    { facebook: { views: '1' }, instagram: { views: 'N/A', likes: '0', comments: '' } },
    null,
  ),
  [
    { platform: 'Facebook', views: '1' },
  ],
)
assert.deepEqual(
  invoicePdfTest.getSocialMarketingPlatformRows(
    { facebook: { views: '1' }, instagram: { views: '2' } },
    null,
  ),
  [
    { platform: 'Facebook', views: '1' },
  ],
)
assert.deepEqual(
  invoicePdfTest.getSocialMarketingPlatformRows(
    { views: '7,455', viewers: '5,908', clicks: '210', likes: '49', comments: 'N/A', shares: 'N/A' },
    null,
  ),
  [
    {
      platform: 'Facebook',
      views: '7,455',
      viewers: '5,908',
      clicks: '210',
      likes: '49',
      comments: 'N/A',
      shares: 'N/A',
    },
  ],
)
assert.deepEqual(
  invoicePdfTest.getSocialMarketingPlatformRows(null, {
    posts: [
      { platform: 'instagram', views: 25, likes: 7, comments: 4 },
    ],
  }),
  [],
)

async function assertInvoicePdfGeneration() {
  const invoice = {
    ...normalizedDraft,
    id: 'invoice-1',
    invoiceNumber: 'STJHR-2026-001',
    amountTotal: '500.00',
  }
  const buffer = await createInvoicePdfBuffer({
    invoice,
    client: {
      businessName: 'Villa One LLC',
      contactName: 'Client One',
      email: 'client@example.com',
      phone: '340-555-0100',
      address: 'St. John, VI',
    },
    properties: [
      {
        slug: 'villa-one',
        name: 'Villa One',
        path: '/rental-properties/villa-one',
        subscriptionStartAt: '2026-08-01',
        listingFeeInterval: 'annual',
      },
    ],
  })

  assert.equal(buffer.subarray(0, 4).toString(), '%PDF')
  assert.equal(getInvoicePdfFilename(invoice), 'STJHR-2026-001.pdf')
}

assertInvoicePdfGeneration()
  .then(() => {
    console.log('Invoice analytics and PDF contract checks passed.')
  })
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
