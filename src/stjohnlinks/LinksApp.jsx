import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { defaultCategories, categoryImage, categoryBackground, categoryInk, categoryLayoutId } from './categoryConfig'
import { directoryRequest } from './api'
import beach from './images/homepage-hero.webp'
import { animateCardLayout } from './cardMotion'
import { CategoryDirectory } from './CategoryDirectory'

export default function LinksApp() {
  const [directory, setDirectory] = useState({ entries: [], categories: defaultCategories, status: 'loading' })
  const [route, setRoute] = useState(window.location.hash)
  const currentRoute = useRef(window.location.hash)
  const trigger = useRef(null)
  const directoryScroll = useRef(0)
  const categories = directory.status === 'ready' ? directory.categories.filter((item) => item.visible) : []
  const categoryColumns = [0, 1, 2].map((column) => categories.filter((item) => item.column === column))
  const category = categories.find((item) => route === `#category/${item.id}`)
  const listing = directory.entries.filter((item) => categories.some((category) => category.id === item.category)).find((item) => route === `#listing/${item.id}`)
  const selected = category || listing
  const selectedKey = category ? category.id : listing ? `listing-${listing.id}` : ''

  const updateRoute = useCallback((hash) => {
    if (currentRoute.current === hash) return
    const previousHash = currentRoute.current
    currentRoute.current = hash
    const update = () => {
      flushSync(() => setRoute(hash))
      window.scrollTo(0, hash.startsWith('#category/') || hash.startsWith('#listing/') ? 0 : directoryScroll.current)
      if (hash.startsWith('#category/') || hash.startsWith('#listing/')) document.getElementById('expanded-title')?.focus({ preventScroll: true })
      else if (trigger.current) document.querySelector(`.links-ad[href="${trigger.current}"]`)?.focus({ preventScroll: true })
    }
    const keyFor = (value) => value.startsWith('#listing/') ? `listing-${value.slice(9)}` : value.startsWith('#category/') ? value.slice(10) : ''
    const oldKey = keyFor(previousHash)
    const newKey = keyFor(hash)
    animateCardLayout(oldKey || newKey, newKey || oldKey, update)
  }, [])
  function openCard(event, hash) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    trigger.current = event.currentTarget.getAttribute('href')
    if (!selected) directoryScroll.current = window.scrollY
    window.history.pushState({ ...window.history.state, linksExpanded: true }, '', hash)
    updateRoute(hash)
  }
  const closeCard = useCallback(() => {
    if (window.history.state?.linksExpanded) window.history.back()
    else {
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
      updateRoute('')
    }
  }, [updateRoute])
  useEffect(() => {
    const change = () => updateRoute(window.location.hash)
    window.addEventListener('popstate', change)
    window.addEventListener('hashchange', change)
    return () => { window.removeEventListener('popstate', change); window.removeEventListener('hashchange', change) }
  }, [updateRoute])
  useEffect(() => {
    if (!selected) return
    const previousTitle = document.title
    document.title = `${selected.label || selected.title} — St. John Links`
    const escape = (event) => { if (event.key === 'Escape') closeCard() }
    window.addEventListener('keydown', escape)
    return () => { document.title = previousTitle; window.removeEventListener('keydown', escape) }
  }, [selected, closeCard])
  useEffect(() => {
    let cancelled = false
    directoryRequest().then((data) => { if (!cancelled) setDirectory({ entries: data.entries, categories: data.categories ?? defaultCategories, status: 'ready' }) })
      .catch(() => { if (!cancelled) setDirectory({ entries: [], categories: defaultCategories, status: 'unavailable' }) })
    return () => { cancelled = true }
  }, [])
  const entries = directory.entries
  const pageNavigation = <nav className="links-page-nav" aria-label="Island pages"><a href="#directory" onClick={(event) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); window.history.pushState(null, '', '#directory'); updateRoute('#directory') }}>Home</a>{categories.map((item) => <a key={item.id} data-category={item.id} style={{backgroundColor: categoryInk(item)}} href={`#category/${item.id}`} aria-current={category?.id === item.id ? 'page' : undefined} onClick={(event) => openCard(event, `#category/${item.id}`)}>{item.label}</a>)}</nav>
  if (selected) {
    const image = category ? categoryImage(category) : listing.imageUrl ? { src: listing.imageUrl, alt: '' } : categoryImage(categories.find((item) => item.id === listing.category))
    const related = category ? entries.filter((entry) => entry.category === category.id) : []
    return <div className="links-paper links-expanded">
      <main className={`links-detail links-detail--${category?.id || listing.category}`}>
        <header className="links-detail-header" style={{ viewTransitionName: `card-${selectedKey}` }}>
          {image && <img key={image.src} src={image.src} alt={image.alt} style={{ viewTransitionName: `photo-${selectedKey}` }} />}
          <div className="links-detail-heading"><h1 id="expanded-title" tabIndex={-1} style={{ viewTransitionName: `label-${selectedKey}` }}>{category ? category.card.title : listing.title}</h1><p className="links-detail-headline" style={{ viewTransitionName: `title-${selectedKey}` }}>{category ? category.card.subtitle : categories.find((item) => item.id === listing.category)?.label}</p><p className="links-detail-description" style={{ viewTransitionName: `description-${selectedKey}` }}>{category ? '' : listing.description}</p></div>
        </header>
        {pageNavigation}
        <section className="links-detail-body" aria-label={category ? `${category.label} resources` : 'Listing information'}>
          <CategoryDirectory category={category?.listingLayout || category?.layout || categories.find((item) => item.id === listing.category)?.listingLayout || categories.find((item) => item.id === listing.category)?.layout || listing.category} entries={category ? related : [listing]} sections={category?.sections || []} status={directory.status} />
        </section>
      </main>
    </div>
  }
  return <div className="links-paper">
    <a className="links-skip" href="#directory">Skip to directory</a>
    <header className="links-banner" style={{ backgroundImage: `linear-gradient(90deg, #344c4a91, #40575a25), url(${beach})` }}>
      <h1 className="links-masthead"><a href="/" className="links-wordmark">St. John <em>Links</em></a></h1>
      <a className="links-starburst" href="#directory" aria-label="The Island Directory"><span>THE <strong>ISLAND</strong><b>DIRECTORY</b></span></a>
      <div className="links-banner-copy"><div className="links-banner-slogan">YOUR CONNECTION TO THE ISLAND</div></div>
    </header>
    <main id="directory" aria-label="Island directory">
      <div className="links-grid">
        {categoryColumns.map((column, index) => <div className="links-column" key={index}>
        {column.map((item) => <a key={item.id} data-style={item.style} href={`#category/${item.id}`} onClick={(event) => openCard(event, `#category/${item.id}`)} aria-label={item.label} className={`links-ad links-ad-category--${item.id} links-ad--${categoryLayoutId(item.layout)} links-home-card links-home-card--${categoryLayoutId(item.layout)}`} style={{ backgroundColor: categoryBackground(item), viewTransitionName: `card-${item.id}` }}>
          <p className="links-ad-category" style={{ backgroundColor: categoryInk(item), viewTransitionName: `label-${item.id}` }}>{item.label}</p>
          {categoryImage(item) && <img className="links-category-photo" src={categoryImage(item).src} alt={categoryImage(item).alt} loading="lazy" style={{ viewTransitionName: `photo-${item.id}` }} />}
          <h3 style={{ viewTransitionName: `title-${item.id}` }}>{item.card.title}</h3><p style={{ viewTransitionName: `description-${item.id}` }}>{item.card.subtitle}</p>
        </a>)}
        </div>)}
      </div>
      <p className="links-directory-status" role="status">{directory.status === 'loading' ? 'Checking for additional directory listings…' : ''}</p>
    </main>
    <footer><a className="links-footer-brand" href="/">St. John Links</a><span>YOUR CONNECTION TO THE ISLAND</span><a href="https://stjohnlinks.com/privacy-policy/">Privacy Policy</a></footer>
  </div>
}
