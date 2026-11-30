let finishPrevious = () => {}
const parts = ['card', 'photo', 'label', 'title', 'description']
const timing = { duration: 900, easing: 'cubic-bezier(.25,.65,.25,1)', fill: 'both' }
function visibleRect(element, part) {
  if (['card', 'photo'].includes(part)) return element.getBoundingClientRect()
  const range = document.createRange()
  range.selectNodeContents(element)
  return range.getBoundingClientRect()
}

function findPart(part, key) {
  return [...document.querySelectorAll('[style]')].find((element) => element.style.viewTransitionName === `${part}-${key}`)
}

// Animate actual element geometry rather than swapping page screenshots.
export function animateCardLayout(fromKey, toKey, update) {
  finishPrevious()
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { update(); return }
  // Page-to-page navigation changes the content, not the card geometry.
  // Crossfade the complete old header once; never replay its text over the new page.
  if (fromKey && toKey && fromKey !== toKey) {
    const source = findPart('card', fromKey)
    const oldHeader = source?.cloneNode(true)
    const oldPageClass = source?.closest('main')?.className || ''
    update()
    const target = findPart('card', toKey)
    if (!oldHeader || !target) return
    // Navigation resets scrolling. Anchor both fading headers to the new bounds,
    // rather than retaining a partially scrolled-away outgoing header.
    const targetRect = target.getBoundingClientRect()
    const overlay = document.createElement('div')
    overlay.className = 'links-motion-overlay'
    overlay.setAttribute('aria-hidden', 'true')
    overlay.inert = true
    const frame = document.createElement('div')
    frame.className = oldPageClass
    Object.assign(frame.style, { position: 'fixed', left: `${targetRect.left}px`, top: `${targetRect.top}px`, width: `${targetRect.width}px`, height: `${targetRect.height}px`, minHeight: '0' })
    Object.assign(oldHeader.style, { width: '100%', height: '100%', minHeight: '0', maxHeight: 'none' })
    oldHeader.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'))
    frame.append(oldHeader)
    overlay.append(frame)
    document.body.append(overlay)
    const fade = { duration: 450, easing: 'ease-in-out', fill: 'both' }
    const animations = [overlay.animate([{ opacity: 1 }, { opacity: 0 }], fade), target.animate([{ opacity: 0 }, { opacity: 1 }], fade)]
    let finished = false
    const cleanup = () => {
      if (finished) return
      finished = true
      overlay.remove()
      animations.forEach((animation) => animation.cancel())
    }
    finishPrevious = cleanup
    Promise.all(animations.map((animation) => animation.finished.catch(() => {}))).then(cleanup)
    return
  }
  const snapshots = parts.map((part) => {
    const element = findPart(part, fromKey)
    if (!element) return null
    const style = getComputedStyle(element)
    return { part, clone: element.cloneNode(true), rect: visibleRect(element, part), css: [...style].map((property) => `${property}:${style.getPropertyValue(property)}`).join(';') }
  }).filter(Boolean)
  update()
  if (!snapshots.length) return
  const focusAfterMotion = document.activeElement
  const overlay = document.createElement('div')
  overlay.className = 'links-motion-overlay'
  overlay.setAttribute('aria-hidden', 'true')
  overlay.inert = true
  document.body.append(overlay)
  const hidden = []
  const animations = []
  let finished = false
  const cleanup = () => {
    if (finished) return
    finished = true
    hidden.forEach(([element, visibility]) => { element.style.visibility = visibility })
    animations.forEach((animation) => animation.cancel())
    overlay.remove()
    if (document.activeElement === document.body && focusAfterMotion?.isConnected) focusAfterMotion.focus({ preventScroll: true })
  }
  finishPrevious = cleanup
  for (const snapshot of snapshots) {
    const target = findPart(snapshot.part, toKey)
    if (!target) continue
    const destination = visibleRect(target, snapshot.part)
    const targetStyle = getComputedStyle(target)
    const clone = snapshot.part === 'card' ? document.createElement('div') : snapshot.clone
    clone.removeAttribute('id')
    clone.style.cssText = snapshot.css
    Object.assign(clone.style, { position: 'fixed', margin: '0', transform: 'none', viewTransitionName: 'none', containerType: 'normal', pointerEvents: 'none', minWidth: '0', maxWidth: 'none', minHeight: '0', maxHeight: 'none', boxSizing: 'border-box', zIndex: snapshot.part === 'card' ? '0' : snapshot.part === 'photo' ? '1' : '2' })
    if (snapshot.part === 'card') clone.style.background = targetStyle.backgroundColor
    overlay.append(clone)
    const from = { left: `${snapshot.rect.left}px`, top: `${snapshot.rect.top}px`, width: `${snapshot.rect.width}px`, height: `${snapshot.rect.height}px` }
    const to = { left: `${destination.left}px`, top: `${destination.top}px`, width: `${destination.width}px`, height: `${destination.height}px` }
    if (snapshot.part === 'photo') {
      from.objectPosition = clone.style.objectPosition
      to.objectPosition = targetStyle.objectPosition
      clone.style.objectFit = targetStyle.objectFit
    }
    if (!['card', 'photo'].includes(snapshot.part)) {
      for (const property of ['fontSize', 'lineHeight', 'letterSpacing', 'color']) {
        from[property] = clone.style[property]
        to[property] = targetStyle[property]
      }
      clone.style.whiteSpace = 'nowrap'
      clone.style.padding = '0'
      clone.style.border = '0'
      clone.style.background = 'none'
      clone.style.textAlign = 'left'
      clone.style.fontFamily = targetStyle.fontFamily
      clone.style.fontWeight = targetStyle.fontWeight
      clone.style.fontStyle = targetStyle.fontStyle
    }
    hidden.push([target, target.style.visibility])
    target.style.visibility = 'hidden'
    animations.push(clone.animate([from, to], timing))
  }
  Promise.all(animations.map((animation) => animation.finished.catch(() => {}))).then(cleanup)
}
