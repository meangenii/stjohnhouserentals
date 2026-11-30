import assert from 'node:assert/strict'
import { inventoryPage } from './audit-stjohnlinks-coverage.mjs'

const inventory = inventoryPage(`<div class="entry-content">
<a href="https://massage.example/"><img alt="Wedding Massages" src="photo.jpg"></a>
<p>Driver information: https://bmv.vi.gov/drivers-license/</p>
<a href="/index.php/charter-boats/">Charter Boats</a>
<a href="/wp-content/uploads/photo.jpg">Photo</a>
<a href="/shelley-gorny-schoenherr/">Artist</a>
<p><a href="https://cafe.example/">Cafe</a> <a href="tel:3405550100">340-555-0100</a></p>
<a href="mailto:artist@example.test">Artist email</a>
</div>`, 'https://stjohnlinks.com/weddings/', 'weddings')
assert.equal(inventory.links.length, 4)
assert.ok(inventory.links.some((link) => link.imageOnly && link.title === 'Wedding Massages'))
assert.ok(inventory.links.some((link) => link.bareUrl && link.url === 'https://bmv.vi.gov/drivers-license/'))
assert.ok(inventory.links.some((link) => link.title === 'Artist'))
assert.deepEqual(inventory.links.find((link) => link.title === 'Cafe').phones, ['340-555-0100'])
assert.equal(inventory.contacts.length, 2)
assert.ok(inventory.excluded.some((link) => link.reason === 'Category/legal navigation'))
assert.ok(inventory.excluded.some((link) => link.reason === 'Media asset'))
console.log('Coverage audit: image-only links, bare URLs, navigation aliases, artist pages, and contact links passed.')
