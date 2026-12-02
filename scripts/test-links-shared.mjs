import assert from 'node:assert/strict'
import { buildSharedLinksCatalog, resolveLinksDirectory } from '../functions/src/linksSharedCatalog.mjs'

const pages = [
  { key: 'stJohnCarRentals', content: { navLabel: 'Car Rentals', directory: { companies: [
    { name: 'Jeep Company', website: 'https://jeeps.example/', phones: ['340-555-0100'] },
    { name: 'Excluded at source', active: false, website: 'https://inactive.example/' },
  ] } } },
  { key: 'localAttractions', content: { path: '/map', navLabel: 'Island Map', dining: { sections: [{ title: 'Cruz Bay', restaurants: [{ name: 'Cafe', cuisine: 'Caribbean', phone: '340-555-0123', location: 'Cruz Bay' }] }] } } },
  { key: 'propertyForSale', content: { details: { contact: { name: 'Broker', website: { href: 'https://realestate.example/' }, phone: '340-555-0199', role: 'Broker' } } } },
  { key: 'carBargeInformation', content: { operators: [{ title: 'Car Barge', rates: { url: 'https://barge.example/' }, meta: { phone: '340-555-0177', names: 'Barge One' } }] } },
  { key: 'passengerFerry', content: { path: '/passenger-ferry', redHook: { meta: ['Telephone: (340) 555-0166 and (340) 555-0167', 'Travel Time: 15 minutes'] } } },
  { key: 'weddings', content: { directory: { entries: [{ id: 'wedding-1', name: 'Wedding Company', website: 'https://weddings.example/' }] } } },
  { key: 'scubaDiving', content: { directory: { entries: [{ name: 'Dive Company', website: 'javascript:alert(1)', description: '<script>bad()</script><b>Diving</b>' }] } } },
]
const properties = [{ id: 'villa', slug: 'villa', name: 'Villa', heroImage: { url: 'https://images.example/villa.jpg' }, shortDescription: 'Two bedrooms', billing: { secret: 'private' } }]
const charters = [{ id: 'boat', name: 'Boat', website: 'https://boats.example/', email: 'boat@example.com', phoneNumber: '340-555-0155' }]
const shared = buildSharedLinksCatalog({ pages, properties, charters })
assert.ok(shared.some((entry) => entry.category === 'car-rentals' && entry.phones[0] === '340-555-0100'))
assert.ok(shared.some((entry) => entry.category === 'dining-st-john' && entry.location === 'Cruz Bay' && entry.url === ''))
assert.ok(shared.some((entry) => entry.category === 'vacation-rentals' && entry.url.endsWith('/rental-properties/villa')))
assert.ok(shared.some((entry) => entry.category === 'property-for-sale' && entry.title === 'Broker' && entry.url === 'https://realestate.example/'))
assert.ok(shared.some((entry) => entry.category === 'ferry-and-barges' && entry.title === 'Car Barge' && entry.url === 'https://barge.example/'))
assert.ok(shared.some((entry) => entry.category === 'charter-boats' && entry.email === 'boat@example.com'))
assert.ok(!shared.some((entry) => entry.title === 'Excluded at source'))
assert.ok(!shared.some((entry) => 'billing' in entry))
assert.equal(shared.find((entry) => entry.category === 'scuba-diving').url, '')
const ferry = shared.find((entry) => entry.title === 'Red Hook Ferry')
assert.equal(ferry.phones.length, 2)
const reordered = buildSharedLinksCatalog({ pages: [...pages].reverse(), properties, charters })
assert.deepEqual(shared.map((entry) => entry.id).sort(), reordered.map((entry) => entry.id).sort(), 'Source reordering cannot invalidate exclusions')
const car = shared.find((entry) => entry.category === 'car-rentals')
const own = { id: 'own-1', title: 'Own Link', category: 'car-rentals', published: true, url: 'https://own.example/' }
const resolved = resolveLinksDirectory(shared, [own, { ...own, id: 'draft', published: false }], { excludedSharedIds: [car.id], order: [own.id, ferry.id] })
assert.equal(resolved[0].id, own.id)
assert.equal(resolved[1].id, ferry.id)
assert.ok(!resolved.some((entry) => entry.id === car.id || entry.id === 'draft'))
assert.ok(resolved.every((entry) => !('sourceLabel' in entry) && !('sourceKey' in entry)))
console.log('Shared Links: structured adapters, safe public projection, stable exclusions, unified order, and live source resolution passed.')

const weddingHome = {id: 'own-wedding-home', category: 'weddings', title: 'Wedding venue', url: 'https://stjohnhouserentals.com/rental-properties/villa/?ref=weddings#photos', imageUrl: '', published: true}
const venue = resolveLinksDirectory(shared, [weddingHome]).find((entry) => entry.id === weddingHome.id)
assert.equal(venue.imageUrl, properties[0].heroImage.url, 'Wedding house links reuse the published rental photo')
assert.equal(venue.url, weddingHome.url, 'The original destination is preserved')
assert.equal(weddingHome.imageUrl, '', 'Resolving a photo never mutates the CMS entry')
assert.equal(resolveLinksDirectory(shared, [{...weddingHome, imageUrl: 'https://images.example/custom.jpg'}]).find((entry) => entry.id === weddingHome.id).imageUrl, 'https://images.example/custom.jpg', 'Explicit photos take precedence')
assert.equal(resolveLinksDirectory(shared, [{...weddingHome, url: 'https://other.example/rental-properties/villa'}]).find((entry) => entry.id === weddingHome.id).imageUrl, '', 'External sites with similar paths cannot match a rental')
assert.equal(resolveLinksDirectory([], [weddingHome])[0].imageUrl, '', 'Missing properties do not invent images')
assert.equal(resolveLinksDirectory(shared, [weddingHome], {excludedSharedIds: shared.filter((entry) => entry.category === 'vacation-rentals').map((entry) => entry.id)}).find((entry) => entry.id === weddingHome.id).imageUrl, properties[0].heroImage.url, 'Photos can be reused when the rental card is excluded from its directory')
