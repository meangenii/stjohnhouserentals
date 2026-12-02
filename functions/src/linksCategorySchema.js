const { HttpError } = require('./firebaseAdmin')
const { isFirebaseStorageUrl } = require('./imagePolicy')
const defaults = require('./linksCategoryDefaults.json')
const builtInIds = new Set(defaults.map((category) => category.id))
const layouts = new Set(defaults.map((category) => category.layout))

function assertLinksImage(value) {
  if (!value) return value
  let valid = false
  try {
    const url = new URL(value)
    const objectPath = url.hostname === 'firebasestorage.googleapis.com'
      ? decodeURIComponent(url.pathname.split('/o/')[1] || '')
      : url.pathname.split('/').slice(2).join('/')
    valid = url.protocol === 'https:' && !url.username && !url.password && isFirebaseStorageUrl(value) && objectPath.startsWith('media/')
  } catch { /* Reject malformed storage URLs. */ }
  if (!valid) throw new HttpError(400, 'Choose an image from the media library.')
  return value
}

function normalizeCategories(input, { publish = false } = {}) {
  if (!Array.isArray(input) || input.length < defaults.length || input.length > 100) throw new HttpError(400, 'Keep existing categories and add up to 100 categories in total. Hide categories instead of deleting them.')
  const seen = new Set()
  const text = (value, limit, required = false) => {
    if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) throw new HttpError(400, 'Category names, titles, and subtitles must be valid text within their length limits.')
    return value.trim()
  }
  const categories = input.map((category) => {
    if (!category || typeof category.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(category.id) || seen.has(category.id) || typeof category.visible !== 'boolean') throw new HttpError(400, 'Every category needs a unique valid ID and visibility setting.')
    seen.add(category.id)
    const section = (value) => {
      if (!value || typeof value !== 'object') throw new HttpError(400, 'Provide homepage card settings.')
      const imageUrl = assertLinksImage(text(value.imageUrl || '', 2000))
      const imageKey = value.imageKey || ''
      if (imageKey && (!builtInIds.has(category.id) || imageKey !== category.id)) throw new HttpError(400, 'Invalid built-in category image.')
      if (publish && category.visible && !imageUrl && !imageKey) throw new HttpError(400, `Choose a homepage image for ${category.label} before publishing.`)
      return { imageUrl, imageKey, title: text(value.title, 120, true), subtitle: text(value.subtitle, 600) }
    }
    const backgroundColor = text(category.backgroundColor || '', 7)
    if (backgroundColor && !/^#[0-9a-f]{6}$/i.test(backgroundColor)) throw new HttpError(400, 'Choose a valid category background color.')
    const color = text(category.color || '', 7)
    if (color && !/^#[0-9a-f]{6}$/i.test(color)) throw new HttpError(400, 'Choose a valid category color.')
    if (!Number.isInteger(category.column) || category.column < 0 || category.column > 2 || !layouts.has(category.layout) || !['sea', 'rose', 'paper', 'sand', 'sage', 'ochre'].includes(category.style)) throw new HttpError(400, 'Choose a valid category layout, color, and column.')
    const listingLayout = category.listingLayout ?? category.layout
    if (!layouts.has(listingLayout)) throw new HttpError(400, 'Choose a valid listing card layout.')
    const card = section(category.card)
    const sectionNames = category.sections ?? defaults.find((item) => item.id === category.id)?.sections ?? []
    if (!Array.isArray(sectionNames) || sectionNames.length > 50) throw new HttpError(400, 'Provide up to 50 resource groups.')
    const sections = [...new Set(sectionNames.map((name) => text(name, 80, true)))]
    if (sections.length !== sectionNames.length) throw new HttpError(400, 'Resource group names must be unique.')
    return { id: category.id, label: text(category.label, 80, true), visible: category.visible, style: category.style, color: color.toLowerCase(), backgroundColor: backgroundColor.toLowerCase(), column: category.column, layout: category.layout, listingLayout, sections, card, header: { ...card } }
  })
  if (defaults.some((category) => !seen.has(category.id))) throw new HttpError(400, 'Existing categories must be retained. Use the visibility setting to hide them.')
  return categories
}

module.exports = { defaultCategories: defaults, normalizeCategories, assertLinksImage }
