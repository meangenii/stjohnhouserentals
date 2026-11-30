import defaults from '../../functions/src/linksCategoryDefaults.json'
import pool from '../content/home_about_pool.jpg'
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
  'vacation-rentals': { src: pool, alt: 'Vacation villa pool overlooking the island' },
  'property-for-sale': { src: property, alt: 'Carved villa doorway opening onto an island terrace and pool' },
  'scuba-diving': { src: reef, alt: 'Parrotfish on a coral reef' },
  'ferry-and-barges': { src: ferry, alt: 'Passenger ferry on the water' },
}

export { defaults as defaultCategories }
export const categoryStyleColors = [
  { style: 'sea', styles: ['sea', 'sand'], label: 'Blue', color: '#285f7c' },
  { style: 'rose', styles: ['rose'], label: 'Rose', color: '#954a38' },
  { style: 'sage', styles: ['sage', 'paper'], label: 'Green', color: '#3e654a' },
  { style: 'ochre', styles: ['ochre'], label: 'Ochre', color: '#855020' },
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
  return categoryStyleColors.find((item) => item.styles.includes(category?.style))?.color || '#285f7c'
}
