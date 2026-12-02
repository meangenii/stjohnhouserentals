const RENTALS_ORIGIN = 'https://www.stjohnhouserentals.com'

function propertyPath(value) {
  if (typeof value !== 'string' || !value) return ''
  try {
    const url = new URL(value, RENTALS_ORIGIN)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !['stjohnhouserentals.com', 'www.stjohnhouserentals.com'].includes(url.hostname)) return ''
    const path = decodeURIComponent(url.pathname).replace(/\/+$/, '')
    return /^\/rental-properties\/[^/]+$/.test(path) ? path : ''
  } catch { return '' }
}

// Reuse published property photos for links to the same home in any category.
// Explicitly selected images take precedence; source records are never changed.
export function resolvePropertyLinkImages(entries = [], propertyEntries = entries) {
  const images = new Map(propertyEntries
    .filter((entry) => entry.category === 'vacation-rentals' && entry.published !== false && entry.imageUrl && propertyPath(entry.url))
    .map((entry) => [propertyPath(entry.url), entry.imageUrl]))
  return entries.map((entry) => {
    const imageUrl = !entry.imageUrl && images.get(propertyPath(entry.url))
    return imageUrl ? { ...entry, imageUrl } : entry
  })
}
