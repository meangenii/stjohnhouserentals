import { useState } from 'react'
import { EditableImage, EditableText } from '../components/AdminInlinePageEdit'
import { EditablePhoneText } from '../components/EditablePhoneText'
import { PageLoadingState } from '../components/PageLoadingState'
import { HeroQuickNav } from '../components/TravelPageQuickNav'
import { getContentImageSrc } from '../lib/contentAssets'
import { richTextValueToPlainText } from '../lib/richTextValue'
import { useStructuredPageContent } from '../lib/useSiteContent'

function DirectionBlock({ direction, pathPrefix }) {
  const [activePeriod, setActivePeriod] = useState('AM')
  const periods = [
    { label: 'AM', matches: /\ba\.?m\.?\b|midnight/i },
    { label: 'PM', matches: /\bp\.?m\.?\b|noon/i },
  ]
  const times = (direction.times ?? []).map((value, index) => ({ value, index, text: richTextValueToPlainText(value) }))
  return (
    <section className="car-barge-schedule-block">
      <div className="passenger-ferry-schedule-heading">
        <EditableText as="h3" label="Direction Heading" path={[...pathPrefix, 'heading']} value={direction.heading} />
        <div className="car-barge-schedule-tab-list" role="group" aria-label="Departure period" data-admin-inline-editable="true">
          {periods.map(period => <button type="button" key={period.label} className={`car-barge-schedule-tab${activePeriod === period.label ? ' is-active' : ''}`} aria-pressed={activePeriod === period.label} onClick={() => setActivePeriod(period.label)}>{period.label}</button>)}
        </div>
      </div>
      <div className="car-barge-schedule-columns passenger-ferry-period-columns passenger-ferry-period-columns--toggle">
        {periods.map(period => <div className="car-barge-schedule-column" key={period.label} hidden={activePeriod !== period.label}>
          <div className="car-barge-time-list passenger-ferry-time-grid">
            {times.filter(time => period.matches.test(time.text)).map(time => (
              <EditableText as="p" className="car-barge-time-entry" key={time.index} label={`Time ${time.index + 1}`} path={[...pathPrefix, 'times', time.index]} value={time.value} />
            ))}
          </div>
          {!times.some(time => period.matches.test(time.text)) ? <p>No {period.label} departures listed.</p> : null}
        </div>)}
        {times.filter(time => !periods.some(period => period.matches.test(time.text))).map(time => (
          <EditableText as="p" className="car-barge-time-entry" key={time.index} label={`Time ${time.index + 1}`} path={[...pathPrefix, 'times', time.index]} value={time.value} />
        ))}
      </div>
    </section>
  )
}

function FerryMeta({ lines = [], sectionKey, children }) {
  return <dl className="car-barge-operator-meta passenger-ferry-information-grid">
    {lines.map((line, index) => <div className="car-barge-operator-meta-card" key={index}>
      <dd><EditablePhoneText label={`${sectionKey} Meta ${index + 1}`} path={[sectionKey, 'meta', index]} value={line} />{/telephone|phone|\d{3}[-.\s]\d{3}[-.\s]\d{4}/i.test(richTextValueToPlainText(line)) ? children : null}</dd>
    </div>)}
  </dl>
}

function FerryScheduleTabs({ section, sectionKey, photo }) {
  const [active, setActive] = useState(0)
  const directions = section.directions ?? []
  return <div className="car-barge-operator-grid">
    <div className="car-barge-operator-media">
      <EditableImage image={section.image ?? { kind: 'image', url: photo }} path={[sectionKey, 'image']} src={getContentImageSrc(section.image) || photo} alt={`${sectionKey === 'redHook' ? 'Red Hook passenger ferry Cruz Bay I' : 'Inter Island ferry Sundance Breeze'}`} loading="lazy" />
    </div>
    <div className="car-barge-operator-content car-barge-schedule-tabs">
      <div className="car-barge-schedule-tab-list" role="tablist" aria-label={`${sectionKey} ferry directions`}>
        {directions.map((direction, index) => <button key={index} type="button" role="tab" id={`${sectionKey}-tab-${index}`} aria-controls={`${sectionKey}-panel-${index}`} aria-selected={active === index} tabIndex={active === index ? 0 : -1} className={`car-barge-schedule-tab${active === index ? ' is-active' : ''}`} onClick={() => setActive(index)} onKeyDown={event => {
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? directions.length - 1 : event.key === 'ArrowRight' ? (index + 1) % directions.length : event.key === 'ArrowLeft' ? (index - 1 + directions.length) % directions.length : null
          if (next !== null) { event.preventDefault(); setActive(next); document.getElementById(`${sectionKey}-tab-${next}`)?.focus() }
        }}>{direction.heading.replace(/<[^>]*>/g, '')}</button>)}
      </div>
      {directions.map((direction, index) => <div key={index} role="tabpanel" hidden={active !== index} id={`${sectionKey}-panel-${index}`} aria-labelledby={`${sectionKey}-tab-${index}`} className="car-barge-schedule-tab-panel"><DirectionBlock direction={direction} pathPrefix={[sectionKey, 'directions', index]} /></div>)}
    </div>
  </div>
}

export function PassengerFerryPage() {
  const page = useStructuredPageContent('passengerFerry')

  if (!page) {
    return <PageLoadingState />
  }

  const heroImageUrl = getContentImageSrc(page.hero.image, { width: 1920, height: 720 })

  return (
    <article className="car-barge-page passenger-ferry-page--barge-layout">
      <section className="car-barge-hero">
        <div className="car-barge-hero-media">
          <div className="car-barge-hero-image-crop">
        {heroImageUrl ? (
          <EditableImage
            alt={page.hero.image.alt}

            decoding="async"
            fetchPriority="high"
            image={page.hero.image}
            path={['hero', 'image']}
            src={heroImageUrl}
          />
        ) : null}
          </div>
        </div>
        <div className="car-barge-hero-overlay">
          <EditableText as="h1" className="car-barge-hero-title" label="Hero Title" multiline path={['hero', 'title']} value={!page.hero.title || page.hero.title === 'Passenger Ferry Information' ? 'Passenger Ferry Schedules' : page.hero.title} />
        </div>
      </section>

      <HeroQuickNav sections={[{ id: 'red-hook-ferry', label: 'Red Hook Ferry' }, { id: 'crown-bay-ferry', label: 'Crown Bay Ferry' }]} />
      <div className="car-barge-page-inner">
        <section className="car-barge-operator" id="red-hook-ferry">
          <div className="car-barge-operator-header">
          <h2 className="passenger-ferry-title-lines">
            {page.redHook.titleLines.map((line, index) => /^(?:Passenger Ferry Schedules?|St\. Thomas\s*[-–—]\s*St\. John|Red Hook, St\. Thomas\s*[-–—]\s*Cruz Bay, St\. John)$/i.test(richTextValueToPlainText(line)) ? null : (
              <EditableText as="span" key={index} label={`Red Hook Title Line ${index + 1}`} path={['redHook', 'titleLines', index]} value={line}>
                {line}
              </EditableText>
            ))}
          </h2>







          </div>

          <FerryScheduleTabs section={page.redHook} sectionKey="redHook" photo="/images/ferries/red-hook.png" />

          <section className="car-barge-rates">
            <EditableText as="h3" label="Rates Title" path={['redHook', 'rates', 'title']} value={page.redHook.rates.title}>
              {page.redHook.rates.title}
            </EditableText>

            <div className="car-barge-rates-copy">
              {page.redHook.rates.lines.map((line, index) => (
                <EditableText as="p" className="car-barge-rates-row" key={index} label={`Rates Line ${index + 1}`} path={['redHook', 'rates', 'lines', index]} value={line}>
                  {line}
                </EditableText>
              ))}
            </div>
          </section>

          <div className="passenger-ferry-information-section">
          <FerryMeta lines={page.redHook.meta} sectionKey="redHook">
          <div className="passenger-ferry-information-websites">
            Official websites:{' '}
            <a className="car-barge-inline-link" href="https://www.transportationservicesusvi.com/" target="_blank" rel="noopener noreferrer">Transportation Services of St. John</a>
            {' · '}
            <a className="car-barge-inline-link" href="https://www.varlack-ventures.com/" target="_blank" rel="noopener noreferrer">Varlack Ventures</a>
          </div>
          </FerryMeta>
          </div>


        </section>

        <section className="car-barge-operator" id="crown-bay-ferry">
          <div className="car-barge-operator-header">
          <EditableText as="h2" label="Crown Bay Title" path={['crownBay', 'title']} value={page.crownBay.title}>
            {page.crownBay.title}
          </EditableText>



          </div>

          <FerryScheduleTabs section={page.crownBay} sectionKey="crownBay" photo="/images/ferries/crown-bay.jpg" />

          <section className="car-barge-rates" aria-label="Crown Bay ferry rates">
            <EditableText as="h3" label="Crown Bay Rates Title" path={['crownBay', 'rates', 'title']} value={page.crownBay.rates?.title ?? 'Crown Bay Ferry Rates'} />
            <div className="car-barge-rates-copy">
              {(page.crownBay.rates?.lines ?? [
                'Adult (Ages 12+) — $20',
                'Senior (Ages 65+) — $15',
                'Child (Ages 3–11) — $10',
                'Infant (Ages 2 & Under) — Free',
              ]).map((line, index) => (
                <EditableText as="p" className="car-barge-rates-row" key={index} label={`Crown Bay Rates Line ${index + 1}`} path={['crownBay', 'rates', 'lines', index]} value={line} />
              ))}
            </div>
          </section>

          <div className="passenger-ferry-information-section">
          <FerryMeta lines={page.crownBay.meta} sectionKey="crownBay">
          <div className="passenger-ferry-information-websites">
            Official website:{' '}
            <a className="car-barge-inline-link" href="https://www.interislandboatservices.com/" target="_blank" rel="noopener noreferrer">Inter Island Boat Services</a>
          </div>
          </FerryMeta>
          </div>
        </section>
      </div>
    </article>
  )
}
