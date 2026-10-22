import { useEffect, useState } from 'react'

const CAR_BARGE_HERO_BOTTOM_PEEK_FALLBACK_PX = 105

function getCarBargeStickySelectionOffset() {
  const pillNavElement = document.querySelector('.car-barge-hero-pills')

  return pillNavElement ? pillNavElement.getBoundingClientRect().height + 32 : Math.round(window.innerHeight * 0.24)
}

function useScrollSpy(ids, defaultId) {
  const [activeId, setActiveId] = useState(defaultId)
  const idsKey = ids.join('|')

  useEffect(() => {
    if (!idsKey) {
      return undefined
    }

    let frameId = 0
    const sectionIds = idsKey.split('|').filter(Boolean)

    function updateActiveSection() {
      frameId = 0

      const sections = sectionIds
        .map((id) => document.getElementById(id))
        .filter(Boolean)

      if (!sections.length) {
        setActiveId(defaultId)
        return
      }

      const selectionY = window.scrollY + getCarBargeStickySelectionOffset()
      const activeSection = sections.reduce((currentActive, section) => {
        const sectionTop = section.getBoundingClientRect().top + window.scrollY

        return sectionTop <= selectionY ? section : currentActive
      }, sections[0])

      setActiveId((currentActiveId) => (currentActiveId === activeSection.id ? currentActiveId : activeSection.id))
    }

    function scheduleActiveSectionUpdate() {
      if (frameId) {
        return
      }

      frameId = window.requestAnimationFrame(updateActiveSection)
    }

    scheduleActiveSectionUpdate()
    window.addEventListener('scroll', scheduleActiveSectionUpdate, { passive: true })
    window.addEventListener('resize', scheduleActiveSectionUpdate)

    return () => {
      window.removeEventListener('scroll', scheduleActiveSectionUpdate)
      window.removeEventListener('resize', scheduleActiveSectionUpdate)
      window.cancelAnimationFrame(frameId)
    }
  }, [defaultId, idsKey])

  return activeId
}

function getCarBargeHeroBottomPeek(pillNavElement) {
  const pillNavMarginTop = pillNavElement
    ? Number.parseFloat(window.getComputedStyle(pillNavElement).marginTop)
    : Number.NaN

  return Number.isFinite(pillNavMarginTop) && pillNavMarginTop < 0
    ? Math.abs(pillNavMarginTop)
    : CAR_BARGE_HERO_BOTTOM_PEEK_FALLBACK_PX
}

function getCarBargeScrollBehavior() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

function scrollToCarBargeHeroBottom() {
  const heroElement = document.querySelector('.car-barge-hero')
  const pillNavElement = document.querySelector('.car-barge-hero-pills')

  if (!heroElement) {
    return
  }

  const heroBottom = heroElement.getBoundingClientRect().bottom + window.scrollY
  const targetTop = Math.max(0, Math.round(heroBottom - getCarBargeHeroBottomPeek(pillNavElement)))

  window.scrollTo({
    top: targetTop,
    left: 0,
    behavior: getCarBargeScrollBehavior(),
  })
}

function scrollToCarBargeSection(sectionId) {
  if (sectionId === 'general-info') {
    scrollToCarBargeHeroBottom()
    return
  }

  const targetElement = document.getElementById(sectionId)

  if (!targetElement) {
    return
  }

  const pillNavElement = document.querySelector('.car-barge-hero-pills')
  const stickyOffset = pillNavElement ? pillNavElement.getBoundingClientRect().height + 16 : 24
  const targetTop = Math.max(0, Math.round(targetElement.getBoundingClientRect().top + window.scrollY - stickyOffset))

  window.scrollTo({
    top: targetTop,
    left: 0,
    behavior: getCarBargeScrollBehavior(),
  })
}

function handleQuickNavClick(event, sectionId) {
  event.preventDefault()
  scrollToCarBargeSection(sectionId)
}

function QuickNavLinks({ activeId, sections }) {
  return sections.map((section) => (
    <a
      className={`car-barge-hero-pill${section.id === activeId ? ' is-active' : ''}`}
      href={`#${section.id}`}
      key={section.id}
      onClick={(event) => handleQuickNavClick(event, section.id)}
    >
      {section.label}
    </a>
  ))
}

export function HeroQuickNav({ sections }) {
  const activeId = useScrollSpy(sections.map(section => section.id), sections[0]?.id ?? '')
  if (!sections.length) {
    return null
  }

  return (
    <nav aria-label="Jump to section" className="car-barge-hero-pills">
      <QuickNavLinks activeId={activeId} sections={sections} />
    </nav>
  )
}
