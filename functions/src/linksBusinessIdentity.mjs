export function directoryNameKey(value) {
  return String(value || '').trim().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '')
}
export function directoryUrlKey(value) {
  if (!value) return ''
  const url = new URL(value)
  return `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/$/, '')}${url.search}`.toLowerCase()
}
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const before = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
      previous = before
    }
  }
  return row[b.length]
}
export function sameDirectoryBusiness(first, second) {
  if (first.category !== second.category) return false
  const a = directoryNameKey(first.title), b = directoryNameKey(second.title)
  if (!a || !b) return false
  if (a === b || (Math.min(a.length, b.length) >= 9 && (a.startsWith(b) || b.startsWith(a)))) return true
  if (Math.min(a.length, b.length) >= 10 && distance(a, b) <= 2) return true
  const phoneKey = (phone) => String(phone).replace(/\D/g, '').slice(-10)
  const phoneMatches = (first.phones || []).some((phone) => phoneKey(phone).length >= 7 && (second.phones || []).some((other) => phoneKey(phone) === phoneKey(other)))
  const words = (title) => String(title).toLowerCase().match(/[a-z]{4,}/g)?.filter((word) => !['john', 'saint', 'restaurant', 'island'].includes(word)) || []
  if (phoneMatches && (a.includes(b) || b.includes(a) || words(first.title).some((word) => words(second.title).includes(word)))) return true
  if (first.url && second.url) {
    try {
      if (directoryUrlKey(first.url) === directoryUrlKey(second.url)) return true
      const firstHost = new URL(first.url).hostname.replace(/^www\./, '')
      const secondHost = new URL(second.url).hostname.replace(/^www\./, '')
      if (firstHost === secondHost && !/facebook|instagram|tripadvisor|stjohnhouserentals|stjohnlinks|google|youtube|vinow|whattodo|\.gov$|cityseeker|myviapp|adventistdirectory/.test(firstHost)) return true
    } catch { return false }
  }
  return false
}
