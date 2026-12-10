import assert from 'node:assert/strict'
import { getPropertyMediaEntries } from '../src/lib/socialPropertyMedia.js'

for (const [slug, name] of [['alessandra', 'Alessandra'], ['bongo-bongo', 'Bongo Bongo']]) {
  const hero = { url: 'https://example.com/hero.jpg', alt: name }
  const gallery = { url: 'https://example.com/gallery.jpg', title: 'Pool' }
  const property = { slug, name, heroImage: hero, gallery: [hero, gallery, null, { url: '' }] }
  const library = { entries: [
    { ownerType: 'property', ownerKey: slug, managedUrl: hero.url },
    { ownerType: 'property', ownerName: name, managedUrl: 'https://example.com/extra.jpg' },
    { ownerType: 'property', ownerKey: 'another-villa', managedUrl: 'https://example.com/unrelated.jpg' },
    { ownerType: 'page', ownerKey: slug, managedUrl: 'https://example.com/page.jpg' },
  ] }
  const entries = getPropertyMediaEntries(library, property)
  assert.deepEqual(entries.map((entry) => entry.managedUrl), [hero.url, gallery.url, 'https://example.com/extra.jpg'])
  assert.equal(entries[1].title, 'Pool')
  assert.equal(getPropertyMediaEntries({}, property).length, 2)
  assert.equal(getPropertyMediaEntries(library, { slug, name }).length, 2)
}
assert.deepEqual(getPropertyMediaEntries(null, null), [])
console.log('Social property gallery picker checks passed.')
