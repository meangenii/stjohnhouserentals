import defaults from '../../functions/src/linksCategoryDefaults.json'
import salesHero from './images/property-sales-hero.jpg'
import reef from '../content/about_parrotfish.jpg'
import wedding from './images/wedding.webp'
import charter from './images/charter.webp'
import property from '../content/about_carved_door_pool.jpg'
import ferry from '../../public/images/ferries/crown-bay.jpg'
import information from './images/information.webp'
import carRentals from './images/car-rentals.webp'
import dining from './images/dining.webp'
export const categoryImages = {
  information: { src: information, alt: 'A St. John church framed by tropical palms' },
  'car-rentals': { src: carRentals, alt: 'A red Jeep on an island road' },
  'dining-st-john': { src: dining, alt: 'Tables set for guests in a restaurant dining room' },
  'charter-boats': { src: charter, alt: 'Sailing catamaran on the water at sunset' },
  weddings: { src: wedding, alt: 'Couples celebrating beach weddings on St. John' },
  'vacation-rentals': { src: property, alt: 'Carved villa doorway opening onto an island terrace and pool' },
  'property-for-sale': { src: salesHero, alt: 'Clear turquoise water beside a green St. John shoreline' },
  'scuba-diving': { src: reef, alt: 'Parrotfish on a coral reef' },
  'ferry-and-barges': { src: ferry, alt: 'Passenger ferry on the water' },
}

export { defaults as defaultCategories }
export const categoryStyleColors = [
  { style: 'sea', styles: ['sea', 'sand'], label: 'Ocean blue', color: '#4e638f' },
  { style: 'rose', styles: ['rose'], label: 'Lavender', color: '#62648b' },
  { style: 'sage', styles: ['sage', 'paper'], label: 'Sea green', color: '#356b57' },
  { style: 'ochre', styles: ['ochre'], label: 'Palm green', color: '#426b60' },
]
export const categoryPageTypeOptions = [
  { id: 'charter-boats', label: 'Large Photo Cards', description: 'Wide photos with prominent titles and contact details in a spacious grid.' },
  { id: 'vacation-rentals', label: 'Photo Card Grid', description: 'Landscape photos above listing details, arranged in a regular grid.' },
  { id: 'property-for-sale', label: 'Photo & Details Side by Side', description: 'A photo beside the listing description and contact details.' },
  { id: 'weddings', label: 'Compact Photo Cards', description: 'Smaller photo cards arranged in a compact grid.' },
  { id: 'dining-st-john', label: 'Filterable List', description: 'A list with food-style filters, locations, and online and phone actions.' },
  { id: 'information', label: 'Grouped Resource List', description: 'Text links organized into named resource groups with jump navigation.' },
  { id: 'car-rentals', label: 'Contact Cards', description: 'Photo cards with a bold title strip and highlighted contact details.' },
  { id: 'ferry-and-barges', label: 'Compact Side-by-Side Cards', description: 'Compact cards with a photo beside the listing details.' },
  { id: 'scuba-diving', label: 'Square Photo Cards', description: 'Square photos above listing descriptions and contact details.' },
]
export const categoryLayoutOptions = defaults.map(({ id, label }) => ({ id, label }))
export function categoryLayoutId(layout) {
  return categoryLayoutOptions.some((item) => item.id === layout) ? layout : 'car-rentals'
}
export function categoryImage(category, section = 'card') {
 const config = category?.[section] || {}
 return config.imageUrl ? {src: config.imageUrl, alt: category.label} : categoryImages[config.imageKey] || (section === 'header' ? categoryImage(category) : undefined)
}

export function categoryInk(category) {
  if (/^#[0-9a-f]{6}$/i.test(category?.color || '')) return category.color
  return categoryStyleColors.find((item) => item.styles.includes(category?.style))?.color || '#4e638f'
}

// Shared by public cards and the editor so unset colors retain the reference palette.
export function categoryBackground(category) {
  if (/^#[0-9a-f]{6}$/i.test(category?.backgroundColor || '')) return category.backgroundColor
  const templates = {
    'charter-boats': '#acd7dd', weddings: '#e8c9d3', information: '#d3e7dd',
    'car-rentals': '#eee2ae', 'vacation-rentals': '#91cfa8',
    'property-for-sale': '#91c8df', 'dining-st-john': '#d3c9e5',
    'ferry-and-barges': '#a6d7df', 'scuba-diving': '#80c79d',
  }
  return templates[category?.layout] || '#d3e7dd'
}

export const categoryColorPresets = [
  { label: 'Ocean blue', background: '#91c8df', heading: '#3c587e' },
  { label: 'Aqua', background: '#acd7dd', heading: '#3b6670' },
  { label: 'Mint', background: '#b2ddc4', heading: '#356b57' },
  { label: 'Lavender', background: '#d3c9e5', heading: '#65517f' },
  { label: 'Lilac', background: '#e0d3eb', heading: '#775580' },
  { label: 'Butter yellow', background: '#eee2ae', heading: '#73602f' },
  { label: 'Primrose', background: '#f1e9c5', heading: '#756537' },
  { label: 'Blush pink', background: '#e8c9d3', heading: '#84566a' },
  { label: 'Dusty rose', background: '#deb8c7', heading: '#7b4f64' },
]
