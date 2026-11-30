import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { extractPage, sameBusiness } from './scrape-stjohnlinks.mjs'
import { resolveLinksDirectory } from '../functions/src/linksSharedCatalog.mjs'

const parsed = extractPage(`<div class="entry-content">
  <h4>CRUZ BAY RESTAURANTS</h4><p><a href="https://cafe.example/">Example Cafe</a> – Caribbean – (340) 555-0100<br><a href="https://cafe.example/">Example Cafe</a></p>
  <h4>CORAL BAY RESTAURANTS</h4><p><a href="https://bay.example/">Bay Restaurant</a> – Seafood – (340) 555-0111</p>
  <a href="javascript:alert(1)">Unsafe</a><a href="https://www.maritimeinjurycenter.com/">Sponsor</a>
  <a href="/car-rentals/">Category navigation</a>
  </div>`, 'dining-st-john', 'dining-st-john')
assert.equal(parsed.records.length, 2)
assert.equal(parsed.records[0].location, 'Cruz Bay')
assert.equal(parsed.records[1].location, 'Coral Bay')
assert.deepEqual(parsed.records[0].phones, ['(340) 555-0100'])
assert.equal(parsed.ignored.length, 2)
assert.equal(sameBusiness({ title: "O’Connor", category: 'car-rentals' }, { title: "O'Connor", category: 'car-rentals' }), true)
assert.equal(sameBusiness({ title: 'REAL ID', url: 'https://www.dhs.gov/real-id', category: 'information' }, { title: 'Passport Information', url: 'https://www.dhs.gov/passport', category: 'information' }), false)
assert.equal(sameBusiness({ title: 'Gecko Gazebo', category: 'dining-st-john', phones: ['340-693-8340'] }, { title: 'Sun Dog Cafe', category: 'dining-st-john', phones: ['340-693-8340'] }), false, 'Distinct venues must not be merged just because they share a phone')
const shared = { id: 'shared-example', title: 'Example Cafe', category: 'dining-st-john', published: true, url: 'https://cafe.example/' }
const imported = { ...shared, id: 'imported-example' }
assert.deepEqual(resolveLinksDirectory([shared], [imported]).map((entry) => entry.id), ['shared-example'])
assert.equal(resolveLinksDirectory([shared], [imported], { excludedSharedIds: [shared.id] }).length, 0, 'Imported duplicates must not bypass shared exclusions')
const data = JSON.parse(await readFile(new URL('../functions/src/linksImportedEntries.json', import.meta.url), 'utf8'))
const report = JSON.parse(await readFile(new URL('../reference/stjohnlinks/2026-10-28/scrape-report.json', import.meta.url), 'utf8'))
assert.equal(new Set(data.entries.map((entry) => entry.id)).size, data.entries.length)
assert.equal(data.entries.length, report.addedCount)
assert.equal(data.entries.filter((entry) => entry.published).length, report.publishedCount)
assert.ok(data.entries.some((entry) => entry.category === 'weddings' && entry.published))
assert.ok(data.entries.some((entry) => entry.category === 'scuba-diving' && entry.published))
for (const review of data.review) assert.equal(data.entries.find((entry) => entry.id === review.id).published, false)
assert.equal(data.entries.find((entry) => entry.title === 'Low Key Watersports').url, 'https://divelowkey.com/')
console.log('Links scrape: extraction, locations, contact details, deduplication, review flags, initial import, and exclusion boundaries passed.')
