import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  envFile: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
})

let browser

try {
  await server.listen()
  const address = server.httpServer.address()
  assert.ok(address && typeof address === 'object', 'Vite must expose a local test server address.')
  const baseUrl = `http://127.0.0.1:${address.port}`
  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage()
  await page.route('**/*', (route) => {
    const requestUrl = new URL(route.request().url())
    return requestUrl.origin === baseUrl && !requestUrl.pathname.startsWith('/api/') ? route.continue() : route.abort()
  })

  // Use only a local DOM fixture; no CMS session, API, or stored content is involved.
  await page.goto(`${baseUrl}/src/lib/richTextFormatting.js`)
  await page.setContent('<!doctype html><html><head></head><body></body></html>')
  const editorCss = await readFile(new URL('../src/index.css', import.meta.url), 'utf8')
  await page.addStyleTag({ content: editorCss.replace(/^@import[^\r\n]*[\r\n]*/gm, '') })
  await page.addStyleTag({ content: await readFile(new URL('../src/styles/blocks.css', import.meta.url), 'utf8') })

  const results = await page.evaluate(async () => {
    const { applyRichTextFontSize } = await import('/src/lib/richTextFormatting.js')

    function createFixture(html) {
      const root = document.createElement('div')
      root.className = 'admin-rich-text-canvas block-rich-text'
      root.contentEditable = 'true'
      root.style.setProperty('--rich-text-p-size', '12pt')
      root.style.setProperty('--rich-text-h2-size', '28pt')
      root.innerHTML = html
      document.body.append(root)
      root.focus()
      return root
    }

    function pointAtOffset(root, offset) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let remaining = offset
      let textNode = walker.nextNode()

      while (textNode) {
        if (remaining <= textNode.length) {
          return { node: textNode, offset: remaining }
        }

        remaining -= textNode.length
        textNode = walker.nextNode()
      }

      throw new Error(`Text offset ${offset} is outside the formatting fixture.`)
    }

    function selectText(root, text, { collapsed = false } = {}) {
      const startOffset = root.textContent.indexOf(text)

      if (startOffset < 0) {
        throw new Error(`Cannot select ${JSON.stringify(text)} in the formatting fixture.`)
      }

      const start = pointAtOffset(root, startOffset)
      const end = pointAtOffset(root, startOffset + text.length)
      const range = document.createRange()
      range.setStart(start.node, start.offset)
      range.setEnd(end.node, end.offset)

      if (collapsed) {
        range.collapse(true)
      }

      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
    }

    function selectAll(root) {
      const range = document.createRange()
      range.selectNodeContents(root)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
    }

    function readText(root) {
      const characters = []
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let textNode = walker.nextNode()

      while (textNode) {
        const style = window.getComputedStyle(textNode.parentElement)

        for (const character of textNode.textContent) {
          characters.push({ character, color: style.color, size: Number.parseFloat(style.fontSize) })
        }

        textNode = walker.nextNode()
      }

      return { characters, html: root.innerHTML, text: root.textContent }
    }

    const results = {}

    {
      const root = createFixture('<p><span style="font-size:12pt">Passenger ferry information</span></p>')
      selectAll(root)
      const changed = applyRichTextFontSize(root, '18pt')
      results.existingSize = { changed, ...readText(root) }
      root.remove()
    }

    {
      const root = createFixture('<p><span style="font-size:12pt;color:#123456">Before <a href="/passenger-ferry"><strong>Alpha</strong> and <em>Beta</em></a> after</span></p>')
      selectText(root, 'ha and Be')
      const changed = applyRichTextFontSize(root, '18pt')
      results.partialSelection = {
        changed,
        href: root.querySelector('a')?.getAttribute('href'),
        italicText: Array.from(root.querySelectorAll('em')).map((element) => element.textContent).join(''),
        strongText: Array.from(root.querySelectorAll('strong')).map((element) => element.textContent).join(''),
        ...readText(root),
      }
      root.remove()
    }

    {
      const root = createFixture('<h2>Ferry routes</h2><p>First <span style="font-size:10pt;color:#123456">departure</span></p><p>Second departure</p>')
      selectAll(root)
      const changed = applyRichTextFontSize(root, '18pt')
      results.multipleBlocks = {
        changed,
        headings: root.querySelectorAll('h2').length,
        paragraphs: root.querySelectorAll('p').length,
        ...readText(root),
      }
      selectAll(root)
      const resetChanged = applyRichTextFontSize(root, 'default')
      results.resetMultipleBlocks = { changed: resetChanged, ...readText(root) }
      root.remove()
    }

    {
      const root = createFixture('<p>Plain <span style="font-size:10pt;color:#123456">small</span> tail</p><p>Other paragraph</p>')
      selectText(root, 'Plain', { collapsed: true })
      const firstChanged = applyRichTextFontSize(root, '18pt', { collapsedBehavior: 'block' })
      const first = readText(root)
      const secondChanged = applyRichTextFontSize(root, '22.5pt', { collapsedBehavior: 'block' })
      results.collapsedBlock = { first, firstChanged, secondChanged, ...readText(root) }
      root.remove()
    }

    {
      const root = createFixture('Plain <span style="font-size:10pt;color:#123456">small</span> tail')
      selectText(root, 'Plain', { collapsed: true })
      const firstChanged = applyRichTextFontSize(root, '18pt', { collapsedBehavior: 'root' })
      const first = readText(root)
      const secondChanged = applyRichTextFontSize(root, '22.5pt', { collapsedBehavior: 'root' })
      results.collapsedRoot = { first, firstChanged, secondChanged, ...readText(root) }
      root.remove()
    }

    {
      const root = createFixture('<p>Unselected text</p>')
      selectText(root, 'Unselected', { collapsed: true })
      results.collapsedSelection = { changed: applyRichTextFontSize(root, '18pt'), ...readText(root) }
      root.remove()
    }

    return results
  })

  function assertSizes(result, start, end, expectedSize, message) {
    const sizes = result.characters.slice(start, end).map((character) => character.size)
    assert.ok(sizes.length > 0, `Expected text for ${message}.`)
    assert.ok(sizes.every((size) => Math.abs(size - expectedSize) < 0.01), `${message}: got ${[...new Set(sizes)].join(', ')}px.`)
  }

  const errors = []

  function check(name, callback) {
    try {
      callback()
      console.log(`PASS ${name}`)
    } catch (error) {
      errors.push(error)
      console.error(`FAIL ${name}: ${error.message}`)
    }
  }

  check('selected existing font sizes are replaced', () => {
    assert.equal(results.existingSize.changed, true)
    assert.equal(results.existingSize.text, 'Passenger ferry information')
    assertSizes(results.existingSize, 0, results.existingSize.text.length, 24, 'Selected text must use 18pt')
  })

  check('partial selection preserves other text, color, emphasis, and links', () => {
    const result = results.partialSelection
    const selectedStart = result.text.indexOf('ha and Be')
    const selectedEnd = selectedStart + 'ha and Be'.length
    assert.equal(result.changed, true)
    assert.equal(result.text, 'Before Alpha and Beta after')
    assertSizes(result, 0, selectedStart, 16, 'Text before the selection must retain 12pt')
    assertSizes(result, selectedStart, selectedEnd, 24, 'Selected text must use 18pt')
    assertSizes(result, selectedEnd, result.text.length, 16, 'Text after the selection must retain 12pt')
    assert.ok(result.characters.every((character) => character.color === 'rgb(18, 52, 86)'), 'Existing text color must remain intact.')
    assert.equal(result.href, '/passenger-ferry')
    assert.equal(result.strongText, 'Alpha')
    assert.equal(result.italicText, 'Beta')
  })

  check('multi-block selections override paragraph and heading CSS', () => {
    const result = results.multipleBlocks
    assert.equal(result.changed, true)
    assert.equal(result.headings, 1)
    assert.equal(result.paragraphs, 2)
    assert.equal(result.text, 'Ferry routesFirst departureSecond departure')
    assertSizes(result, 0, result.text.length, 24, 'All selected blocks must use 18pt')
  })

  check('Default restores block sizes and preserves text color', () => {
    const result = results.resetMultipleBlocks
    assert.equal(result.changed, true)
    assertSizes(result, 0, 'Ferry routes'.length, 28 * (96 / 72), 'Heading must return to its configured size')
    assertSizes(result, 'Ferry routes'.length, result.text.length, 16, 'Paragraphs must return to their configured size')
    const coloredStart = result.text.indexOf('departure')
    assert.equal(result.characters[coloredStart].color, 'rgb(18, 52, 86)')
  })

  for (const [name, result, scopedText] of [
    ['collapsed block', results.collapsedBlock, 'Plain small tail'],
    ['collapsed root', results.collapsedRoot, 'Plain small tail'],
  ]) {
    check(`${name} sizing replaces nested sizes and can be applied again`, () => {
      assert.equal(result.firstChanged, true)
      assert.equal(result.secondChanged, true)
      assertSizes(result.first, 0, scopedText.length, 24, 'First application must size the whole scope')
      assertSizes(result, 0, scopedText.length, 30, 'Second application must size the same scope')

      if (name === 'collapsed block') {
        assertSizes(result, scopedText.length, result.text.length, 16, 'The other paragraph must retain its size')
      }
    })
  }

  check('the default selection policy leaves a plain caret unchanged', () => {
    assert.equal(results.collapsedSelection.changed, false)
    assertSizes(results.collapsedSelection, 0, results.collapsedSelection.text.length, 16, 'Unselected text must retain its size')
  })

  assert.equal(errors.length, 0, `${errors.length} rich text formatting regression(s) failed.`)
  console.log('Rich text font size browser regressions passed.')
} finally {
  await browser?.close()
  await server.close()
}
