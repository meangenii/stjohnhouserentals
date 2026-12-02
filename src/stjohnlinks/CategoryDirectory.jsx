import './directoryCards.css'
import { useEffect, useRef, useState } from 'react'
import { buildPhoneHref, formatPhoneNumber } from '../lib/contactLinks'
import { buildRestaurantOnlineHref } from '../lib/restaurantLinks'
import { informationSectionFor, informationSections } from './informationSections'

const diningFoodFilters = [
  { id: 'caribbean', label: 'Caribbean', pattern: /caribbean/i },
  { id: 'american', label: 'American', pattern: /american/i },
  { id: 'seafood', label: 'Seafood', pattern: /seafood/i },
  { id: 'bbq', label: 'BBQ', pattern: /bbq|barbeque/i },
  { id: 'italian', label: 'Italian', pattern: /italian|pizza/i },
  { id: 'mexican', label: 'Mexican', pattern: /mexican|tacos?/i },
  { id: 'mediterranean', label: 'Mediterranean', pattern: /mediterranean/i },
  { id: 'deli-bakery', label: 'Deli & Bakery', pattern: /deli|delicatessen|bakery/i },
  { id: 'desserts', label: 'Desserts', pattern: /desserts?|desert|scoops|delights/i },
  { id: 'vegan-healthy', label: 'Vegan & Healthy', pattern: /vegan|healthy/i },
  { id: 'food-trucks', label: 'Food Trucks', pattern: /food truck/i },
]

function DirectoryPicture({ entry }) {
  const holder = useRef(null)
  const [active, setActive] = useState(() => typeof IntersectionObserver === 'undefined')
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [generatedSource, setGeneratedSource] = useState('')
  useEffect(() => {
    if (entry.imageUrl || !entry.url) return
    if (!('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(([item]) => {
      if (item.isIntersecting) { setActive(true); observer.disconnect() }
    }, { rootMargin: '300px' })
    observer.observe(holder.current)
    return () => observer.disconnect()
  }, [entry.imageUrl, entry.url])
  useEffect(() => {
    if (!active || entry.imageUrl || !entry.url || failed) return
    const controller = new AbortController()
    let objectUrl = ''
    let retryTimer = 0
    const previewUrl = `https://s0.wp.com/mshots/v1/${encodeURIComponent(entry.url)}?w=640&h=480&links_attempt=${attempt}`
    fetch(previewUrl, { cache: 'no-store', signal: controller.signal }).then(async (response) => {
      const contentType = response.headers.get('content-type') || ''
      if (!response.ok || !contentType.startsWith('image/') || contentType.includes('image/gif')) {
        if (attempt >= 3) setFailed(true)
        else retryTimer = window.setTimeout(() => setAttempt((value) => value + 1), 3000 * (attempt + 1))
        return
      }
      objectUrl = URL.createObjectURL(await response.blob())
      setGeneratedSource(objectUrl)
    }).catch((error) => {
      if (error.name !== 'AbortError') setFailed(true)
    })
    return () => {
      controller.abort()
      window.clearTimeout(retryTimer)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [active, attempt, entry.imageUrl, entry.url, failed])
  const source = entry.imageUrl || generatedSource
  const displaySource = source && !failed ? source : ''
  const showFallback = !displaySource
  return <div ref={holder} className={`links-business-media${showFallback ? ' links-business-media--location' : ''}${entry.imageUrl && displaySource ? ' links-business-media--image' : ''}`}>
    {displaySource && <img
      src={displaySource}
      alt={entry.imageUrl ? entry.title : `${entry.title} website preview`}
      loading="lazy"
      onError={() => setFailed(true)}
    />}
    {showFallback && <span>{entry.location || entry.title}</span>}
    {entry.location && displaySource && <span className="links-business-location">{entry.location}</span>}
  </div>
}

function DirectoryCard({ entry }) {
  return <article className="links-business">
      <div className="links-business-picture">
        <DirectoryPicture entry={entry} />
        {entry.url && <a className="links-business-picture-link" href={entry.url} aria-label={`Visit ${entry.title}`} target="_blank" rel="noopener noreferrer" />}
      </div>
      <div className="links-business-copy">
        <h2>{entry.url ? <a href={entry.url} target="_blank" rel="noopener noreferrer">{entry.title}</a> : entry.title}</h2>
        {entry.description && <p>{entry.description}</p>}
        <div className="links-business-contact">
          {(entry.phones || []).map((phone) => buildPhoneHref(phone) ? <a key={phone} href={buildPhoneHref(phone)}>{formatPhoneNumber(phone)}</a> : <span key={phone}>{phone}</span>)}
          {entry.email && <a href={`mailto:${entry.email}`}>{entry.email}</a>}
        </div>
      </div>
    </article>
}

function DiningDirectory({ entries, status }) {
  const [foodType, setFoodType] = useState('all')
  const filteredEntries = foodType === 'all' ? entries : entries.filter((entry) => {
    const filter = diningFoodFilters.find((option) => option.id === foodType)
    return filter ? filter.pattern.test([entry.title, entry.description].filter(Boolean).join(' ')) : true
  })

  return <section className="links-dining-directory" aria-label="Dining directory">
    <div className="links-dining-tools">
      <span className="links-dining-tools-label">Food style</span>
      <div className="links-dining-pills" role="group" aria-label="Filter restaurants by food style">
        {[{ id: 'all', label: 'All Food Types' }, ...diningFoodFilters].map((filter) => <button
          aria-pressed={foodType === filter.id}
          className="links-dining-pill"
          key={filter.id}
          type="button"
          onClick={() => setFoodType(filter.id)}
        >{filter.label}</button>)}
      </div>
      <p aria-live="polite">Showing {filteredEntries.length} {filteredEntries.length === 1 ? 'place' : 'places'}</p>
    </div>
    <div className="links-dining-list">
      {filteredEntries.map((entry) => {
        const phone = (entry.phones || []).find((value) => buildPhoneHref(value))
        const onlineHref = buildRestaurantOnlineHref({ name: entry.title, location: entry.location, website: entry.url })
        return <article className="links-dining-row" key={entry.id}>
          <h2>{entry.title}</h2>
          <p className="links-dining-cuisine">{entry.description || 'Food style not listed'}</p>
          <p className="links-dining-location">{entry.location || 'Location not listed'}</p>
          <a className="links-dining-inline-action" href={onlineHref} target="_blank" rel="noopener noreferrer">Find online</a>
          {phone
            ? <a className="links-dining-inline-action links-dining-inline-action--phone" href={buildPhoneHref(phone)}>Call {formatPhoneNumber(phone)}</a>
            : <span className="links-dining-inline-action links-dining-inline-action--unavailable">Phone not listed</span>}
        </article>
      })}
    </div>
    {!filteredEntries.length && status === 'ready' && <p className="links-category-empty">No restaurants match this food style.</p>}
  </section>
}

function InformationEntry({ entry }) {
  const genericDescription = /^(?:Important phone number|Medical services|Emergency services|Place of worship|Banking services|Postal and business services|Travel information|Island information and services)\.?$/i.test(entry.description || '')
  return <li className="links-information-entry">
    <h3>{entry.url ? <a href={entry.url} target="_blank" rel="noopener noreferrer">{entry.title}</a> : entry.title}</h3>
    {entry.description && !genericDescription && <p>{entry.description}</p>}
    {entry.location && <span>{entry.location}</span>}
    <div className="links-business-contact">
      {(entry.phones || []).map((phone) => buildPhoneHref(phone) ? <a key={phone} href={buildPhoneHref(phone)}>{formatPhoneNumber(phone)}</a> : <span key={phone}>{phone}</span>)}
      {entry.email && <a href={`mailto:${entry.email}`}>{entry.email}</a>}
    </div>
  </li>
}

export function CategoryDirectory({ category, entries, status, sections: configuredSections = [] }) {
  if (category === 'dining-st-john') return <DiningDirectory entries={entries} status={status} />
  if (category === 'information' && entries.length) {
    const grouped = entries.reduce((map, entry) => {
      const section = informationSectionFor(entry)
      map.set(section, [...(map.get(section) || []), entry])
      return map
    }, new Map())
    const preferredSections = configuredSections.length ? configuredSections : informationSections
    const sections = [...preferredSections, ...[...grouped.keys()].filter((name) => !preferredSections.includes(name))]
    const visibleSections = sections.filter((name) => grouped.has(name))
    const sectionId = (name) => `information-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
    const jumpToSection = (name) => {
      const heading = document.getElementById(sectionId(name))
      heading?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
      heading?.focus({ preventScroll: true })
    }
    return <section className="links-information-sections" aria-label="Information directory">
      <nav className="links-information-menu" aria-label="Information sections">{visibleSections.map((name) => <button key={name} type="button" onClick={() => jumpToSection(name)}>{name}</button>)}</nav>
      {visibleSections.map((name) => <section className="links-information-group" key={name} aria-labelledby={sectionId(name)}>
        <h2 id={sectionId(name)} tabIndex="-1">{name}</h2>
        <ul className="links-information-list">{grouped.get(name).map((entry) => <InformationEntry entry={entry} key={entry.id} />)}</ul>
      </section>)}
    </section>
  }
  return <section className={`links-category-directory links-category-directory--${category}`} aria-label="Directory listings">
    {entries.map((entry) => <DirectoryCard entry={entry} key={entry.id} />)}
    {!entries.length && status === 'ready' && <p className="links-category-empty">No links have been published in this category yet.</p>}
  </section>
}
