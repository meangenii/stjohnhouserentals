import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from '../lib/router'
import { FacebookLikeShare } from '../components/FacebookLikeShare'
import { RichTextValue } from '../components/RichTextValue'
import { SiteLikeButton } from '../components/SiteLikeButton'
import { SocialShareButtons } from '../components/SocialShareButtons'
import { waitForAdminIdToken } from '../lib/adminAuth'
import { DEFAULT_SITE_DESCRIPTION, useDocumentMeta } from '../lib/documentMeta'
import { findInternalNavigationTarget } from '../lib/internalLinkNavigation'
import { normalizeSiteHtml } from '../lib/normalizeSiteHtml'
import { getCharterBySlug } from '../lib/charterRepository'
import { buildRemoteImageUrl } from '../lib/remoteImage'
import { buildBreadcrumbJsonLd, buildCanonicalUrl, getCanonicalPath } from '../../shared/seoMetadata.js'

function stripLinkProtocol(value) {
  return String(value ?? '').trim().replace(/^mailto:/i, '').replace(/^tel:/i, '').replace(/^https?:\/\//i, '')
}

function getCharterContactActionLabel(action, charter) {
  if (action?.isMailto) {
    return stripLinkProtocol(charter?.email || action.href || action.label)
  }

  if (action?.isPhone) {
    return stripLinkProtocol(charter?.phoneNumber || action.href || action.label)
  }

  if (!action?.isInternal) {
    return stripLinkProtocol(charter?.website || action.href || action.label)
  }

  return String(action?.label ?? '').trim()
}

export function CharterBoatDetailPage() {
  const { slug = '' } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const isAdminPreview = location.pathname.startsWith('/admin/charter-preview/') || searchParams.get('preview') === 'admin'
  const [state, setState] = useState({ status: 'loading' })
  const charter = state.status === 'ready' ? state.charter : null
  const documentTitle =
    state.status === 'not-found'
      ? 'Charter Not Found'
      : state.status === 'error'
        ? 'Charter Unavailable'
        : charter?.pageTitle || charter?.name || 'Charter Boat'
  const documentDescription = charter?.shortDescription || DEFAULT_SITE_DESCRIPTION
  const charterCanonicalPath = charter?.path || getCanonicalPath(`/charter-boat-rentals/${slug}`)
  const contactActions = Array.isArray(charter?.externalLinks)
    ? charter.externalLinks
        .filter((link) => link?.href)
        .map((link) => ({
          ...link,
          label: getCharterContactActionLabel(link, charter),
        }))
        .filter((link) => link.label)
    : []
  const charterStructuredData = charter
    ? buildBreadcrumbJsonLd([
        { name: 'Home', path: '/' },
        { name: 'Charter Boats', path: '/boats' },
        { name: charter.name, path: charter.path },
      ])
    : null

  useDocumentMeta({
    canonicalPath: charterCanonicalPath,
    description: documentDescription,
    image: charter?.heroImage,
    imageAlt: charter?.heroImage?.alt || charter?.name || documentTitle,
    priority: 1,
    structuredData: charterStructuredData,
    title: documentTitle,
    type: 'article',
  })

  useEffect(() => {
    let cancelled = false

    const loadCharter = async () => {
      if (!isAdminPreview) {
        return getCharterBySlug(slug)
      }

      const authToken = await waitForAdminIdToken()

      if (!authToken) {
        throw new Error('Sign in as an admin to preview unpublished charter drafts.')
      }

      return getCharterBySlug(slug, { authToken })
    }

    loadCharter()
      .then((charter) => {
        if (cancelled) {
          return
        }

        if (!charter) {
          setState({ status: 'not-found' })
          return
        }

        setState({ status: 'ready', charter })
      })
      .catch((error) => {
        if (!cancelled) {
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : 'Unknown charter load error',
          })
        }
      })

    return () => {
      cancelled = true
    }
  }, [isAdminPreview, slug])

  if (state.status === 'loading') {
    return (
      <section className="page-section property-page property-page--status">
        <h1>Loading charter...</h1>
      </section>
    )
  }

  if (state.status === 'error') {
    return (
      <section className="page-section property-page property-page--status">
        <h1>Charter unavailable</h1>
        <p>{state.message}</p>
      </section>
    )
  }

  if (state.status === 'not-found') {
    return (
      <section className="page-section property-page property-page--status">
        <h1>Charter not found</h1>
      </section>
    )
  }

  return (
    <article className="snapshot-page">
      <div className="snapshot-page-inner">
        {charter.heroImage?.url ? (
          <div className="detail-hero">
            <img
              alt={charter.heroImage.alt || charter.name}
              className="detail-hero-image"
              decoding="async"
              loading="eager"
              src={buildRemoteImageUrl(charter.heroImage, { width: 1400, height: 960, mode: 'fit' })}
            />
          </div>
        ) : null}

        <div className="social-engagement-row">
          {isAdminPreview ? <span className="admin-chip">Draft preview</span> : null}
          {!isAdminPreview ? <SiteLikeButton itemId={charter.slug} itemType="charter" title={charter.name} /> : null}
          {!isAdminPreview ? (
            <FacebookLikeShare
              itemId={charter.slug}
              itemType="charter"
              title={charter.name}
              url={buildCanonicalUrl(charterCanonicalPath)}
            />
          ) : null}
          {!isAdminPreview ? (
            <SocialShareButtons
              description={documentDescription}
              imageUrl={charter.heroImage ? buildRemoteImageUrl(charter.heroImage, { width: 1200, height: 800 }) : ''}
              itemId={charter.slug}
              itemType="charter"
              title={charter.name}
              url={buildCanonicalUrl(charterCanonicalPath)}
            />
          ) : null}
        </div>

        {contactActions.length > 0 ? (
          <div className="property-contact-actions charter-contact-actions" aria-label={`${charter.name} contact links`}>
            {contactActions.map((action, index) => {
              const isExternal = !action.isMailto && !action.isPhone && !action.isInternal

              return (
                <a
                  className={`button-link ${index === 0 ? 'button-link--primary' : 'button-link--secondary'} property-contact-button`.trim()}
                  href={action.href}
                  key={`${action.href}-${action.label}`}
                  rel={isExternal ? 'noopener noreferrer' : undefined}
                  target={isExternal ? '_blank' : undefined}
                >
                  {action.label}
                </a>
              )
            })}
          </div>
        ) : null}

        {charter.contentHtml ? (
          <div
            className="snapshot-flow"
            dangerouslySetInnerHTML={{ __html: normalizeSiteHtml(charter.contentHtml) }}
            onClick={(event) => {
              const nextPath = findInternalNavigationTarget(event)

              if (nextPath) {
                event.preventDefault()
                navigate(nextPath)
              }
            }}
          />
        ) : (
          <div className="snapshot-flow">
            <h1>{charter.name}</h1>
            {charter.shortDescription ? <RichTextValue as="p" value={charter.shortDescription} /> : null}
          </div>
        )}
      </div>
    </article>
  )
}
