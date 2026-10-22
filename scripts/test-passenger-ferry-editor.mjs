import assert from 'node:assert/strict'
import react from '@vitejs/plugin-react'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const fixturePath = '/__passenger-ferry-editor-test'
const fixtureModule = 'virtual:passenger-ferry-editor-test'
const fixture = {
  contentModel: 'passenger-ferry',
  key: 'passengerFerry',
  hero: { image: {} },
  redHook: {
    titleLines: ['Passenger ferry', '<span style="font-size: 12pt;">Ferry schedule</span>'],
    meta: ['Call 340-555-1234'],
    directions: [{ heading: 'Leaving Red Hook', times: ['8:00 AM', '9:00 AM'] }],
    rates: { title: 'Rates', lines: ['$10 each way'] },
  },
  crownBay: {
    title: 'Crown Bay ferry',
    routeLine: 'Crown Bay to St. John',
    meta: ['Call 340-555-5678'],
    directions: [{ heading: 'Leaving Crown Bay', times: ['10:00 AM'] }],
  },
}

const server = await createServer({
  configFile: false,
  envFile: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'passenger-ferry-editor-fixture',
      resolveId(id) {
        if (id === fixtureModule) return `\0${fixtureModule}`
      },
      load(id) {
        if (id !== `\0${fixtureModule}`) return
        return `
          import React, { useState } from 'react'
          import { createRoot } from 'react-dom/client'
          import { AdminPageEditorCanvas, AdminPagePreview } from '/src/components/AdminPagePreview.jsx'
          import { AdminStructuredPageEditor } from '/src/components/AdminStructuredPageEditor.jsx'
          import '/src/index.css'
          function Fixture() {
            const [page, setPage] = useState(${JSON.stringify(fixture)})
            const [mode, setMode] = useState('canvas')
            const props = { onChange: setPage, page, pageKey: 'passengerFerry', siteShell: { theme: {} } }
            return React.createElement(React.Fragment, null,
              React.createElement('nav', { 'aria-label': 'Test views' },
                ...['canvas', 'fields', 'preview'].map(view => React.createElement('button', {
                  key: view, onClick: () => setMode(view), type: 'button'
                }, view))
              ),
              React.createElement('output', { hidden: true, 'data-testid': 'ferry-draft' }, JSON.stringify(page)),
              React.createElement('div', { className: mode === 'fields' ? 'admin-document-grid admin-document-grid--content' : '' },
                React.createElement(mode === 'canvas' ? AdminPageEditorCanvas : mode === 'preview' ? AdminPagePreview : AdminStructuredPageEditor, props)
              )
            )
          }
          createRoot(document.getElementById('root')).render(React.createElement(Fixture))
        `
      },
      configureServer(devServer) {
        devServer.middlewares.use(fixturePath, async (_request, response) => {
          response.setHeader('Content-Type', 'text/html')
          response.end(await devServer.transformIndexHtml(fixturePath,
            `<!doctype html><div id="root"></div><script type="module" src="/@id/__x00__${fixtureModule}"></script>`))
        })
      },
    },
    react({ fastRefresh: false }),
  ],
  optimizeDeps: { include: ['react', 'react-dom/client'] },
  server: { host: '127.0.0.1', port: 0 },
})

async function selectContents(locator) {
  await locator.click()
  await locator.evaluate(element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
  })
}

async function assertFontSize(locator, points) {
  const sizes = await locator.evaluate(element => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const sizes = []
    while (walker.nextNode()) {
      if (walker.currentNode.textContent.trim()) sizes.push(parseFloat(getComputedStyle(walker.currentNode.parentElement).fontSize))
    }
    return sizes
  })
  assert.ok(sizes.length, 'The ferry field should contain text.')
  for (const size of sizes) assert.ok(Math.abs(size - points * 96 / 72) < 0.01, `Expected ${points}pt, got ${size}px: ${await locator.innerHTML()}`)
}

let browser
try {
  await server.listen()
  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: { height: 1000, width: 1440 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  // The fixture only edits React state. Block API and external requests so it cannot use live CMS data.
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    return url.hostname === '127.0.0.1' && !url.pathname.startsWith('/api/') ? route.continue() : route.abort()
  })
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}${fixturePath}`)
  const views = page.getByRole('navigation', { name: 'Test views' })
  assert.equal(await page.locator('.car-barge-operator-header h2').count(), 2)
  assert.equal(await page.locator('.car-barge-operator-meta-card').count(), 2)
  assert.equal(await page.locator('#red-hook-ferry .car-barge-time-entry').count(), 2)
  for (const id of ['red-hook-ferry', 'crown-bay-ferry']) {
    const order = await page.locator(`#${id}`).evaluate(section =>
      Array.from(section.children).filter(element => element.matches('.car-barge-operator-grid, .car-barge-rates, .passenger-ferry-information-section')).map(element =>
        element.matches('.car-barge-operator-grid') ? 'schedule' : element.matches('.car-barge-rates') ? 'rates' : 'info',
      ),
    )
    assert.deepEqual(order, ['schedule', 'rates', 'info'])
  }
  assert.equal(await page.locator('.car-barge-operator-header h2').first().evaluate(element => getComputedStyle(element).color), 'rgb(255, 255, 255)')

  const directionTabs = page.getByRole('tablist', { name: 'redHook ferry directions' })
  await directionTabs.getByRole('tab').first().focus()
  await page.keyboard.press('End')
  assert.equal(await directionTabs.getByRole('tab').last().getAttribute('aria-selected'), 'true')
  await page.keyboard.press('Home')
  assert.equal(await directionTabs.getByRole('tab').first().getAttribute('aria-selected'), 'true')
  assert.equal(await page.locator('.car-barge-operator-media img').count(), 2)

  const title = page.locator('.car-barge-operator-header h2 > span').first()
  const toolbar = page.locator('.admin-inline-format-toolbar')

  await title.click()
  assert.equal(await page.evaluate(() => window.getSelection().isCollapsed), true, 'Clicking a field should place a caret without requiring text selection.')
  await toolbar.getByRole('button', { name: 'Size', exact: true }).click()
  await page.getByRole('listbox', { name: 'Size' }).getByRole('option', { name: /27pt/ }).click()
  assert.equal(await title.getAttribute('data-admin-inline-editing'), 'true', 'Choosing a size should keep the selected ferry field active.')
  await assertFontSize(title, 27)

  await selectContents(title)
  await toolbar.getByRole('button', { name: 'Size', exact: true }).click()
  const sizeMenu = page.getByRole('listbox', { name: 'Size' })
  await sizeMenu.getByRole('textbox', { name: 'Custom font size' }).fill('22')
  await sizeMenu.getByRole('button', { name: 'Apply', exact: true }).click()
  assert.equal(await title.getAttribute('data-admin-inline-editing'), 'true', 'Applying a custom size should keep the ferry field active.')
  await assertFontSize(title, 22)
  await toolbar.getByRole('button', { name: 'Done', exact: true }).click()

  const formattedTitle = page.locator('.car-barge-operator-header h2 > span').nth(1)
  await selectContents(formattedTitle)
  await toolbar.getByRole('button', { name: 'Size', exact: true }).click()
  await page.getByRole('listbox', { name: 'Size' }).getByRole('option', { name: /18pt/ }).click()
  await assertFontSize(formattedTitle, 18)
  await toolbar.getByRole('button', { name: 'Done', exact: true }).click()

  const draft = JSON.parse(await page.getByTestId('ferry-draft').textContent())
  assert.match(draft.redHook.titleLines[0], /font-size:\s*22pt/)
  assert.match(draft.redHook.titleLines[1], /font-size:\s*18pt/)
  await views.getByRole('button', { name: 'preview', exact: true }).click()
  await assertFontSize(page.locator('.car-barge-operator-header h2 > span').first(), 22)
  await assertFontSize(page.locator('.car-barge-operator-header h2 > span').nth(1), 18)

  await views.getByRole('button', { name: 'fields', exact: true }).click()
  const headingEditor = page.locator('.admin-rich-text-editor').filter({ hasText: 'Heading Lines' })
  const headingCanvas = headingEditor.locator('.admin-rich-text-canvas')
  await selectContents(headingCanvas)
  await headingEditor.getByRole('button', { name: 'Size', exact: true }).click()
  await page.getByRole('listbox', { name: 'Size' }).getByRole('option', { name: /27pt/ }).click()
  await assertFontSize(headingCanvas, 27)
  await views.getByRole('button', { name: 'preview', exact: true }).click()
  await assertFontSize(page.locator('.car-barge-operator-header h2 > span').first(), 27)
  await assertFontSize(page.locator('.car-barge-operator-header h2 > span').nth(1), 27)
  const finalDraft = JSON.parse(await page.getByTestId('ferry-draft').textContent())
  assert.equal(finalDraft.redHook.titleLines.length, 2, 'Formatting should preserve the structured heading lines.')
  assert.deepEqual(errors, [], 'The ferry editor should not raise browser errors.')
  console.log('Passenger ferry editor font-size interaction tests passed.')
} finally {
  await browser?.close()
  await server.close()
}
