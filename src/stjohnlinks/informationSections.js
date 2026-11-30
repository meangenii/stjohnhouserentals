export const informationSections = [
  'Important Phone Numbers',
  'Medical Services',
  'Pharmacy',
  'Travel Information',
  'Places of Worship',
  'Banking',
  'Postal Services',
]

export function informationSectionFor(entry) {
  if (informationSections.includes(entry.section)) return entry.section
  const text = `${entry.title || ''} ${entry.description || ''}`.toLowerCase()
  if (/worship|church|baptist|moravian|witness|bahai|anglican|methodist|fellowship|adventist/.test(text)) return 'Places of Worship'
  if (/bank/.test(text)) return 'Banking'
  if (/postal|post office|mailbox|mailing/.test(text)) return 'Postal Services'
  if (/passport|real id|immigration|travel information/.test(text)) return 'Travel Information'
  if (/pharmacy|drugstore/.test(text)) return 'Pharmacy'
  if (/clinic|hospital|medical|health center|family practice/.test(text)) return 'Medical Services'
  if (/emergency|phone number|directory assistance|dial-a-ride|tourist info|national park/.test(text)) return 'Important Phone Numbers'
  return entry.section || 'Uncategorized'
}
