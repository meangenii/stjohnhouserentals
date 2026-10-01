import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { getAnnualInvoicePeriods } from '../src/lib/invoicePeriods.js'

const today = '2026-09-18'
assert.deepEqual(getAnnualInvoicePeriods({ subscriptionStartAt: '2026-10-01' }, today), {
  serviceStartDate: '2026-10-01', serviceEndDate: '2027-09-30',
  analyticsStartDate: '2025-10-01', analyticsEndDate: '2026-09-30',
})
assert.deepEqual(getAnnualInvoicePeriods({ subscriptionStartAt: '2020-01-01', renewalDueAt: '2026-10-01' }, today),
  getAnnualInvoicePeriods({ subscriptionStartAt: '2026-10-01' }, today))
assert.deepEqual(getAnnualInvoicePeriods({ subscriptionStartAt: '2024-02-29' }, '2024-02-29'), {
  serviceStartDate: '2024-02-29', serviceEndDate: '2025-02-27',
  analyticsStartDate: '2023-02-28', analyticsEndDate: '2024-02-28',
})
assert.deepEqual(getAnnualInvoicePeriods({ subscriptionStartAt: '2025-06-01' }, today), {
  serviceStartDate: '2026-06-01', serviceEndDate: '2027-05-31',
  analyticsStartDate: '2025-06-01', analyticsEndDate: '2026-05-31',
})
assert.deepEqual(getAnnualInvoicePeriods({ subscriptionStartAt: '2020-06-01' }, today),
  getAnnualInvoicePeriods({ subscriptionStartAt: '2025-06-01' }, today))
assert.deepEqual(getAnnualInvoicePeriods({ subscriptionStartAt: '2025-04-01' }, today), {
  serviceStartDate: '2026-04-01', serviceEndDate: '2027-03-31',
  analyticsStartDate: '2025-04-01', analyticsEndDate: '2026-03-31',
})
assert.equal(getAnnualInvoicePeriods({ subscriptionStartAt: '2024-10-01' }, today).serviceStartDate, '2025-10-01')
assert.equal(getAnnualInvoicePeriods({ subscriptionStartAt: '2025-06-01' }, '2026-06-01').serviceStartDate, '2026-06-01')
assert.equal(getAnnualInvoicePeriods({ subscriptionStartAt: '2026-06-01' }, today).serviceStartDate, '2027-06-01')
assert.equal(getAnnualInvoicePeriods({ subscriptionStartAt: '2024-02-29' }, '2027-03-01').serviceEndDate, '2028-02-28')
assert.equal(getAnnualInvoicePeriods({ subscriptionStartAt: '2024-02-29' }, '2025-03-01').analyticsStartDate, '2024-02-29')
assert.equal(getAnnualInvoicePeriods({ subscriptionStartAt: '2020-01-01', renewalDueAt: '2025-06-01' }, today).serviceStartDate, '2025-06-01')
assert.equal(getAnnualInvoicePeriods({ subscriptionStartAt: '2026-02-30' }).analyticsStartDate, '')
assert.equal(getAnnualInvoicePeriods(null).analyticsEndDate, '')

const properties = [
  { slug: 'palladio%E2%80%99s-view', name: 'Palladio View', subscriptionStartAt: '2025-06-01', renewalDueAt: '', clientId: 'client-1' },
  { slug: 'desert-rose-villa', name: 'Desert Rose Villa', subscriptionStartAt: '2025-04-01', renewalDueAt: '', clientId: 'client-1' },
  { slug: 'missing-dates', name: 'Missing Dates', subscriptionStartAt: '', renewalDueAt: '', clientId: 'client-1' },
]
const analyticsRequests = []
const invoiceRequests = []
const pageErrors = []
const server = await createServer({
  configFile: false,
  envFile: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'client-analytics-fixture',
      enforce: 'pre',
      resolveId(id) {
        if (id === 'virtual:client-analytics-test') return '\0virtual:client-analytics-test'
      },
      load(id) {
        if (id === '\0virtual:client-analytics-test') {
          return `import React from 'react'
            import { createRoot } from 'react-dom/client'
            import { AdminClientsPanel } from '/src/components/AdminClientsPanel.jsx'
            createRoot(document.getElementById('root')).render(React.createElement(AdminClientsPanel, {
              authUser: { uid: 'fixture-user' }, initialClientId: 'client-1',
              initialPropertySlug: 'palladio%E2%80%99s-view'
            }))`
        }
        if (id.replaceAll('\\', '/').endsWith('/src/lib/adminAuth.js')) {
          return 'export async function getAdminIdToken() { return "fixture-token" }'
        }
      },
      configureServer(devServer) {
        devServer.middlewares.use('/__client-analytics-test', async (_request, response) => {
          response.setHeader('Content-Type', 'text/html')
          response.end(await devServer.transformIndexHtml('/__client-analytics-test',
            '<!doctype html><div id="root"></div><script type="module" src="/@id/__x00__virtual:client-analytics-test"></script>'))
        })
      },
    },
    react({ fastRefresh: false }),
  ],
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api') },
  optimizeDeps: { include: ['react', 'react-dom/client'] },
  server: { host: '127.0.0.1', port: 0 },
})

let browser
try {
  await server.listen()
  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage()
  await page.clock.setFixedTime(new Date(`${today}T12:00:00Z`))
  page.on('pageerror', (error) => {
    pageErrors.push(error.message)
    console.error(error.message)
  })
  // Every API request is intercepted. This check never reads or writes live CMS data.
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    let payload = {}
    if (url.pathname === '/api/admin/clients') {
      payload = { clients: [{ id: 'client-1', contactName: 'Test Client', businessName: 'Test Rentals' }] }
    } else if (url.pathname === '/api/admin/properties/catalog') {
      payload = { properties }
    } else if (url.pathname.includes('/analytics/properties/')) {
      analyticsRequests.push(url)
      const views = url.pathname.includes('desert-rose') ? 0 : 18
      payload = { analytics: {
        status: 'ready', dateRange: { startDate: url.searchParams.get('startDate'), endDate: url.searchParams.get('endDate') },
        dataAvailability: { status: views > 0 ? 'full' : 'none', hasData: views > 0 },
        metrics: { views, activeUsers: views, sessions: views }, daily: [], sources: [],
      } }
    } else if (url.pathname.endsWith('/invoices')) {
      if (request.method() === 'POST') {
        const draft = request.postDataJSON()
        invoiceRequests.push(draft)
        const views = draft.propertySlugs[0].includes('desert-rose') ? 0 : 18
        payload = { invoice: {
          ...draft, id: `invoice-${invoiceRequests.length}`, invoiceNumber: 'TEST-001', status: 'draft',
          analyticsSnapshots: [{
            propertySlug: draft.propertySlugs[0], status: 'ready',
            dateRange: { startDate: draft.analyticsStartDate, endDate: draft.analyticsEndDate },
            dataAvailability: { status: views > 0 ? 'full' : 'none', hasData: views > 0 },
            metrics: { views, activeUsers: views, sessions: views },
          }],
        } }
      } else {
        payload = { invoices: [] }
      }
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(payload) })
  })
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__client-analytics-test`)
  await page.getByRole('button', { name: /^Palladio View/ }).waitFor()
  for (const property of properties.slice(0, 2)) {
    await page.getByRole('button', { name: new RegExp(`^${property.name}`) }).click()
    const panel = page.getByRole('region', { name: `${property.name} analytics`, exact: true })
    const expectedStart = property.slug.startsWith('palladio') ? '2025-06-01' : '2025-04-01'
    const expectedEnd = property.slug.startsWith('palladio') ? '2026-05-31' : '2026-03-31'
    const expectedLabel = property.slug.startsWith('palladio') ? 'Jun 1, 2025 - May 31, 2026' : 'Apr 1, 2025 - Mar 31, 2026'
    await panel.getByText(`Google Analytics: ${expectedLabel}`, { exact: true }).waitFor()
    const views = property.slug.startsWith('palladio') ? '18' : '0'
    if (views === '0') {
      await panel.getByText('No Google Analytics data found for this property in the selected billing period.', { exact: true }).waitFor()
      assert.equal(await panel.locator('.admin-client-metric strong').count(), 0)
    } else {
      assert.equal(await panel.locator('.admin-client-metric strong').first().textContent(), views)
    }
    const created = page.waitForResponse((response) => response.url().endsWith('/invoices') && response.request().method() === 'POST')
    await page.getByRole('button', { name: /Generate Invoice/i }).click()
    await created
    if (views === '0') {
      await page.locator('.admin-client-invoice-website-report').waitFor({ state: 'detached' })
    } else {
      await page.locator('.admin-client-invoice-website-report').getByText(`Views: ${views} Visitors: ${views} Sessions: ${views}`, { exact: true }).waitFor()
    }
    const draft = invoiceRequests.at(-1)
    assert.equal(draft.propertySlugs[0], property.slug)
    assert.equal(draft.analyticsStartDate, expectedStart)
    assert.equal(draft.analyticsEndDate, expectedEnd)
    assert.equal(draft.serviceStartDate, property.slug.startsWith('palladio') ? '2026-06-01' : '2026-04-01')
    assert.equal(draft.serviceEndDate, property.slug.startsWith('palladio') ? '2027-05-31' : '2027-03-31')
    assert.equal(draft.socialMarketingReport.dateLabel, expectedLabel)
    assert.equal(draft.analyticsSnapshots, undefined, 'Invoice GA reports must be fetched for the annual dates')
    const clientRequest = analyticsRequests.findLast((url) => decodeURIComponent(url.pathname.split('/').at(-1)) === property.slug)
    assert.equal(clientRequest.searchParams.get('startDate'), draft.analyticsStartDate)
    assert.equal(clientRequest.searchParams.get('endDate'), draft.analyticsEndDate)
  }
  assert.equal(invoiceRequests.length, 2)
  assert.ok(analyticsRequests.length >= 2)
  const requestCount = analyticsRequests.length
  await page.getByRole('button', { name: 'Missing Dates', exact: true }).click()
  await page.getByText('Set and save a subscription start date to view annual statistics.', { exact: true }).waitFor()
  assert.equal(analyticsRequests.length, requestCount, 'Missing billing dates must not fall back to a 30-day report')
  assert.equal(await page.getByRole('button', { name: /Generate Invoice/i }).isDisabled(), true)
  assert.deepEqual(pageErrors, [])
  console.log('Clients and invoice prior-year statistics match; upcoming service dates, leap years, and missing dates passed.')
} finally {
  await browser?.close()
  await server.close()
}
