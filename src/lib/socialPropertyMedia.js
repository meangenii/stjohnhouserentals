function normalizeAdminMediaSearchValue(value) {
  let decoded = String(value ?? '').trim()
  try { decoded = decodeURIComponent(decoded) } catch { /* Keep malformed encoded names searchable. */ }
  return decoded.toLowerCase().replace(/\s+/g, ' ').trim()
}

export function getPropertyMediaEntries(library, property) {
  const propertySlug = normalizeAdminMediaSearchValue(property?.slug)
  const propertyName = normalizeAdminMediaSearchValue(property?.name)

  const libraryEntries = (Array.isArray(library?.entries) ? library.entries : [])
    .filter((entry) => {
      if (entry?.ownerType !== 'property') {
        return false
      }

      const ownerKey = normalizeAdminMediaSearchValue(entry.ownerKey)
      const ownerName = normalizeAdminMediaSearchValue(entry.ownerName)
      const folderPath = normalizeAdminMediaSearchValue(entry.folderPath)

      return (
        (propertySlug && (ownerKey === propertySlug || folderPath.endsWith(`/properties/${propertySlug}`) || folderPath.includes(`/properties/${propertySlug}/`)))
        || (propertyName && ownerName === propertyName)
      )
    })
    .sort((left, right) => {
      const leftHero = String(left?.fileName ?? '').toLowerCase().includes('hero') ? 0 : 1
      const rightHero = String(right?.fileName ?? '').toLowerCase().includes('hero') ? 0 : 1

      return leftHero - rightHero || String(left?.fileName ?? '').localeCompare(String(right?.fileName ?? ''))
    })

  const galleryEntries = [property?.heroImage, ...(Array.isArray(property?.gallery) ? property.gallery : [])]
    .filter((asset) => String(asset?.url ?? '').trim())
    .map((asset) => ({
      ...asset,
      id: String(asset.url).trim(),
      managedUrl: String(asset.url).trim(),
    }))
  const seenUrls = new Set()
  return [...galleryEntries, ...libraryEntries].filter((entry) => {
    const url = String(entry?.managedUrl ?? '').trim()
    if (!url || seenUrls.has(url)) return false
    seenUrls.add(url)
    return true
  })
}
