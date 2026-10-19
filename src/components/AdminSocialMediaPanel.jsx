import { useEffect, useMemo, useRef, useState } from 'react'
import { getAdminIdToken } from '../lib/adminAuth'
import { loadAdminMediaLibrary, normalizeAdminMediaSearchValue } from '../lib/adminMediaLibrary'
import {
  createAdminSocialPost,
  deleteAdminSocialPost,
  getAdminPropertySocialSummary,
  getAdminSocialConnectionStatus,
  hideAdminExternalSocialPost,
  refreshAdminSocialPostMetrics,
  retryAdminSocialPost,
  setAdminSocialPostHidden,
  updateAdminSocialPost,
  uploadAdminSocialVideo,
} from '../lib/adminSocialApi'
import { getSocialVideoWarnings } from '../lib/socialVideo'
import { listAllProperties } from '../lib/propertyRepository'
import { buildRemoteImageUrl } from '../lib/remoteImage'

const PLATFORM_LABELS = { facebook: 'Facebook', instagram: 'Instagram' }
const USER_SHARE_ENGAGEMENT_VISIBLE = false
const ENGAGEMENT_METRIC_LABELS = [
  ['siteLikes', 'Site Likes'],
  ['facebookLikes', 'Facebook Likes'],
  ['facebookShareClicks', 'Facebook Shares'],
  ['pinterestShareClicks', 'Pinterest Shares'],
  ['twitterShareClicks', 'X Shares'],
  ['whatsappShareClicks', 'WhatsApp Shares'],
  ['emailShareClicks', 'Email Shares'],
  ['nativeShareClicks', 'Other Shares'],
]
const BLANK_COMPOSE_DRAFT = { message: '', imageUrl: '', videoUrl: '', platforms: { facebook: false, instagram: false } }

function PlatformIcon({ platform }) {
  if (platform === 'instagram') {
    return (
      <span aria-hidden="true" className="admin-social-platform-icon admin-social-platform-icon--instagram">
        <svg focusable="false" viewBox="0 0 24 24">
          <rect height="15" rx="4.2" width="15" x="4.5" y="4.5" />
          <circle cx="12" cy="12" r="3.4" />
          <circle cx="16.4" cy="7.6" r="0.8" />
        </svg>
      </span>
    )
  }

  return (
    <span aria-hidden="true" className="admin-social-platform-icon admin-social-platform-icon--facebook">
      <svg focusable="false" viewBox="0 0 24 24">
        <path d="M14.1 8.1h2.1V4.8c-.4-.1-1.6-.2-3-.2-3 0-5 1.8-5 5.2v2.9H4.9v3.7h3.3v7h4v-7h3.3l.5-3.7h-3.8v-2.5c0-1.1.3-2.1 1.9-2.1Z" />
      </svg>
    </span>
  )
}

function getMediaDisplayName(entry) {
  return String(entry?.title || entry?.alt || entry?.fileName || entry?.originalFileName || 'Media image').trim()
}

function getPublishedPlatforms(post) {
  return (Array.isArray(post?.platformResults) ? post.platformResults : [])
    .filter((result) => result.status === 'published' && result.externalId)
    .map((result) => result.platform)
    .filter(Boolean)
}

function promptForPlatformAction(post, actionLabel) {
  const platforms = getPublishedPlatforms(post)

  if (platforms.length === 0) {
    return []
  }

  const platformText = platforms.join(', ')
  const value = window.prompt(
    `${actionLabel} from which live platform? Type one of: ${platformText}, all, or cms-only.`,
    platforms.length === 1 ? platforms[0] : 'all',
  )

  if (value === null) {
    return null
  }

  const normalized = String(value).trim().toLowerCase()

  if (!normalized || normalized === 'cms-only' || normalized === 'cms only') {
    return []
  }

  if (normalized === 'all') {
    return platforms
  }

  return platforms.filter((platform) => normalized.split(/[\s,]+/).includes(platform))
}

function getPropertyMediaEntries(library, property) {
  const propertySlug = normalizeAdminMediaSearchValue(property?.slug)
  const propertyName = normalizeAdminMediaSearchValue(property?.name)

  if (!propertySlug && !propertyName) {
    return []
  }

  return (Array.isArray(library?.entries) ? library.entries : [])
    .filter((entry) => {
      if (entry?.ownerType !== 'property') {
        return false
      }

      const ownerKey = normalizeAdminMediaSearchValue(entry.ownerKey)
      const ownerName = normalizeAdminMediaSearchValue(entry.ownerName)
      const folderPath = normalizeAdminMediaSearchValue(entry.folderPath)

      return (
        (propertySlug && (ownerKey === propertySlug || folderPath.endsWith(`/properties/${propertySlug}`) || folderPath.includes(`/properties/${propertySlug}/`)))
        || (propertyName && ownerName === propertyName)
      )
    })
    .sort((left, right) => {
      const leftHero = String(left?.fileName ?? '').toLowerCase().includes('hero') ? 0 : 1
      const rightHero = String(right?.fileName ?? '').toLowerCase().includes('hero') ? 0 : 1

      return leftHero - rightHero || String(left?.fileName ?? '').localeCompare(String(right?.fileName ?? ''))
    })
}

function comparePropertyNames(left, right) {
  return String(left?.name ?? '').localeCompare(String(right?.name ?? ''), undefined, { sensitivity: 'base' })
}

function formatDateTime(value) {
  if (!value) {
    return ''
  }

  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString()
}

function normalizeDateInputValue(value) {
  const normalized = String(value ?? '').trim().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) ? normalized : ''
}

function getAppliedDateRange(summary) {
  const engagementRange = summary?.visitorEngagement?.dateRange ?? null
  const summaryRange = summary?.dateRange ?? null
  const engagementStartDate = normalizeDateInputValue(engagementRange?.startDate)
  const engagementEndDate = normalizeDateInputValue(engagementRange?.endDate)

  if (engagementStartDate && engagementEndDate) {
    return { startDate: engagementStartDate, endDate: engagementEndDate }
  }

  return {
    startDate: normalizeDateInputValue(summaryRange?.startDate),
    endDate: normalizeDateInputValue(summaryRange?.endDate),
  }
}

function formatNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(number) : '0'
}

function hasMetricValue(value) {
  return value !== null && value !== undefined && value !== ''
}

function getMetricSummary(metrics) {
  if (!metrics || typeof metrics !== 'object') {
    return ''
  }

  return [
    ['likes', 'likes'],
    ['comments', 'comments'],
    ['shares', 'shares'],
    ['views', 'views'],
    ['viewers', 'viewers'],
    ['clicks', 'clicks'],
  ]
    .filter(([key]) => hasMetricValue(metrics[key]))
    .map(([key, label]) => `${formatNumber(metrics[key])} ${label}`)
    .join(' / ')
}

function createExternalHistoryPost(post) {
  const platform = String(post?.platform ?? '').trim().toLowerCase()
  const externalId = String(post?.externalId ?? '').trim()
  const metrics = {
    views: post.views,
    viewers: post.viewers,
    clicks: post.clicks,
    likes: post.likes,
    comments: post.comments,
    shares: post.shares,
  }

  return {
    id: `external-${platform}-${externalId}`,
    externalHistory: true,
    externalId,
    platform,
    externalUrl: String(post?.permalinkUrl ?? '').trim(),
    imageUrl: String(post?.imageUrl ?? '').trim(),
    message: String(post?.message ?? '').trim() || 'Related external post',
    createdAt: String(post?.createdTime ?? '').trim(),
    createdBy: 'outside this CMS',
    platformResults: [
      {
        platform,
        status: 'published',
        externalId,
        message: '',
        metrics,
        metricsRefreshedAt: '',
      },
    ],
  }
}

function PlatformResultChip({ result, onRefreshMetrics, refreshing }) {
  const label = PLATFORM_LABELS[result.platform] || result.platform
  const metricSummary = getMetricSummary(result.metrics)
  const refreshedAt = formatDateTime(result.metricsRefreshedAt)
  const statusMessage = String(result.message ?? '').trim()

  if (result.status === 'not_connected') {
    return (
      <div className="admin-social-post-chip admin-social-post-chip--not-connected">
        <strong>{label}</strong>
        <span>Not connected</span>
      </div>
    )
  }

  if (result.status === 'failed') {
    return (
      <div className="admin-social-post-chip admin-social-post-chip--failed">
        <strong>{label}</strong>
        <span>{result.message || 'Publishing failed.'}</span>
      </div>
    )
  }

  return (
    <div className="admin-social-post-chip admin-social-post-chip--published">
      <strong>{label}</strong>
      <span>{metricSummary || 'Published'}</span>
      {statusMessage ? <span>{statusMessage}</span> : null}
      {result.externalId ? <span>ID: {result.externalId}</span> : null}
      {refreshedAt ? <span>Metrics refreshed {refreshedAt}</span> : null}
      <button className="button-link button-link--ghost admin-social-refresh-metrics" disabled={refreshing} onClick={onRefreshMetrics} type="button">
        {refreshing ? 'Refreshing...' : 'Refresh metrics'}
      </button>
    </div>
  )
}

function SocialPostCard({
  actionPostId,
  editImageUrl,
  editing,
  editMessage,
  mediaEntries,
  onCancelEdit,
  onDeletePost,
  onEditImageChange,
  onHideExternalPost,
  onEditMessageChange,
  onRefreshMetrics,
  onRetryPost,
  onSaveEdit,
  onStartEdit,
  onToggleHidden,
  post,
  refreshingPostId,
}) {
  const platformResults = Array.isArray(post.platformResults) ? post.platformResults : []
  const isBusy = actionPostId === post.id || refreshingPostId === post.id
  const isExternalHistory = post.externalHistory === true
  const canRetry = !isExternalHistory && platformResults.some((result) => result.status !== 'published')
  const editableMediaEntries = Array.isArray(mediaEntries) ? mediaEntries : []

  return (
    <li className={`admin-social-post-card ${post.hidden ? 'admin-social-post-card--hidden' : ''}`}>
      {post.videoUrl ? <video aria-label="Post video" className="admin-social-post-thumbnail" controls preload="metadata" src={post.videoUrl} /> : (editing ? editImageUrl : post.imageUrl) ? <img alt="" className="admin-social-post-thumbnail" src={editing ? editImageUrl : post.imageUrl} /> : null}
      <div className="admin-social-post-body">
        {editing ? (
          <>
            <label className="admin-field admin-field--full-width">
              <span>Post text</span>
              <textarea rows={3} value={editMessage} onChange={(event) => onEditMessageChange(event.target.value)} />
            </label>
            {!post.videoUrl ? <div className="admin-field admin-field--full-width admin-social-media-library-field">
              <span>CMS image</span>
              {editableMediaEntries.length > 0 ? (
                <div className="admin-social-media-grid admin-social-media-grid--compact">
                  <button
                    className={`admin-social-media-tile admin-social-media-tile--none ${!editImageUrl ? 'admin-social-media-tile--selected' : ''}`}
                    type="button"
                    onClick={() => onEditImageChange('')}
                  >
                    No image
                  </button>
                  {editableMediaEntries.map((entry) => {
                    const imageUrl = String(entry.managedUrl ?? '').trim()
                    const isSelected = editImageUrl === imageUrl
                    const displayName = getMediaDisplayName(entry)

                    return (
                      <button
                        aria-pressed={isSelected}
                        className={`admin-social-media-tile ${isSelected ? 'admin-social-media-tile--selected' : ''}`}
                        key={entry.id || entry.storagePath || imageUrl}
                        title={displayName}
                        type="button"
                        onClick={() => onEditImageChange(imageUrl)}
                      >
                        <img alt={entry.alt || displayName} loading="lazy" src={buildRemoteImageUrl(imageUrl, { width: 240, height: 180, mode: 'fit' }) || imageUrl} />
                        <span>{displayName}</span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="admin-note">No media library images found for this property.</p>
              )}
            </div> : <p className="admin-note">Video attachment retained. Create a new post to use a different video.</p>}
          </>
        ) : (
          <p className="admin-social-post-message">{post.message}</p>
        )}
        <p className="admin-social-post-meta">
          {formatDateTime(post.createdAt)} {post.createdBy ? `by ${post.createdBy}` : ''}
          {isExternalHistory ? ' / found by property match' : ''}
          {post.hidden ? ' / hidden' : ''}
        </p>
        <div className="admin-social-post-chips">
          {platformResults.map((result) => (
            <PlatformResultChip
              key={result.platform}
              onRefreshMetrics={() => onRefreshMetrics(post.id)}
              refreshing={refreshingPostId === post.id}
              result={result}
            />
          ))}
        </div>
        <div className="admin-social-post-actions">
          {post.externalUrl ? (
            <a className="button-link button-link--ghost" href={post.externalUrl} rel="noopener noreferrer" target="_blank">
              Open post
            </a>
          ) : null}
          {isExternalHistory ? null : editing ? (
            <>
              <button className="button-link button-link--primary" disabled={isBusy || !editMessage.trim()} onClick={() => onSaveEdit(post)} type="button">
                Save
              </button>
              <button className="button-link button-link--ghost" disabled={isBusy} onClick={onCancelEdit} type="button">
                Cancel
              </button>
            </>
          ) : (
            <>
              <button className="button-link button-link--ghost" disabled={isBusy} onClick={() => onStartEdit(post)} type="button">
                Edit post
              </button>
              <button className="button-link button-link--ghost" disabled={isBusy} onClick={() => onToggleHidden(post)} type="button">
                {post.hidden ? 'Unhide' : 'Hide'}
              </button>
              {canRetry ? (
                <button className="button-link button-link--primary" disabled={isBusy} onClick={() => onRetryPost(post)} type="button">
                  {isBusy ? 'Retrying...' : 'Retry failed'}
                </button>
              ) : null}
              <button className="button-link button-link--ghost" disabled={isBusy} onClick={() => onDeletePost(post)} type="button">
                Delete
              </button>
            </>
          )}
          {isExternalHistory ? (
            <button className="button-link button-link--ghost" disabled={isBusy} onClick={() => onHideExternalPost(post)} type="button">
              Hide from history
            </button>
          ) : null}
        </div>
      </div>
    </li>
  )
}

export function AdminSocialMediaPanel({ authUser }) {
  const [propertiesState, setPropertiesState] = useState({ status: 'loading', properties: [], message: '' })
  const [selectedPropertySlug, setSelectedPropertySlug] = useState('')
  const [connectionStatus, setConnectionStatus] = useState(null)
  const [dateRange, setDateRange] = useState({ startDate: '', endDate: '' })
  const [summaryState, setSummaryState] = useState({ status: 'idle', summary: null, message: '' })
  const [composeDraft, setComposeDraft] = useState(BLANK_COMPOSE_DRAFT)
  const [composeStatus, setComposeStatus] = useState({ state: 'idle', message: '' })
  const [selectedVideo, setSelectedVideo] = useState(null)
  const videoInputRef = useRef(null)
  useEffect(() => () => {
    if (selectedVideo?.previewUrl) URL.revokeObjectURL(selectedVideo.previewUrl)
  }, [selectedVideo?.previewUrl])
  const [metricsStatus, setMetricsStatus] = useState({ state: 'idle', message: '' })
  const [refreshingPostId, setRefreshingPostId] = useState('')
  const [postActionState, setPostActionState] = useState({ postId: '', state: 'idle', message: '' })
  const [editingPostId, setEditingPostId] = useState('')
  const [editImageUrl, setEditImageUrl] = useState('')
  const [editMessage, setEditMessage] = useState('')
  const [includeHiddenPosts, setIncludeHiddenPosts] = useState(false)
  const [mediaState, setMediaState] = useState({ status: 'idle', entries: [], message: '' })
  const summaryRequestIdRef = useRef(0)

  const selectedProperty = useMemo(
    () => propertiesState.properties.find((property) => property.slug === selectedPropertySlug) ?? null,
    [propertiesState.properties, selectedPropertySlug],
  )
  const hasSelectedProperty = Boolean(selectedPropertySlug && selectedProperty)

  async function loadSummary(slug, range) {
    const requestId = summaryRequestIdRef.current + 1
    summaryRequestIdRef.current = requestId

    setSummaryState((current) => ({ ...current, status: 'loading', message: '' }))

    try {
      const authToken = await getAdminIdToken()

      if (!authToken) {
        throw new Error('Sign in to view social activity.')
      }

      const summary = await getAdminPropertySocialSummary(slug, { ...range, includeHidden: includeHiddenPosts, authToken })

      if (summaryRequestIdRef.current !== requestId) {
        return null
      }

      const appliedDateRange = getAppliedDateRange(summary)

      if (appliedDateRange?.startDate && appliedDateRange?.endDate) {
        setDateRange({ startDate: appliedDateRange.startDate, endDate: appliedDateRange.endDate })
      }

      setSummaryState({ status: 'ready', summary, message: '' })
      return summary
    } catch (error) {
      if (summaryRequestIdRef.current === requestId) {
        setSummaryState({ status: 'error', summary: null, message: error instanceof Error ? error.message : 'Unable to load social activity.' })
      }

      return null
    }
  }

  useEffect(
    () => () => {
      summaryRequestIdRef.current += 1
    },
    [],
  )

  useEffect(() => {
    let cancelled = false

    async function load() {
      if (!authUser?.uid) {
        setPropertiesState({ status: 'error', properties: [], message: 'Sign in to manage social media.' })
        return
      }

      try {
        const authToken = await getAdminIdToken()

        if (!authToken) {
          throw new Error('Sign in to manage social media.')
        }

        const [properties, status] = await Promise.all([
          listAllProperties({ authToken }),
          getAdminSocialConnectionStatus({ authToken }),
        ])

        if (cancelled) {
          return
        }

        const sortedProperties = [...properties].sort(comparePropertyNames)
        setPropertiesState({ status: 'ready', properties: sortedProperties, message: '' })
        setConnectionStatus(status)
        setSelectedPropertySlug((current) => current || sortedProperties[0]?.slug || '')
      } catch (error) {
        if (!cancelled) {
          setPropertiesState({ status: 'error', properties: [], message: error instanceof Error ? error.message : 'Unable to load properties.' })
        }
      }
    }

    load()

    return () => {
      cancelled = true
    }
  }, [authUser?.uid])

  useEffect(() => {
    let cancelled = false

    async function loadPropertyMedia() {
      if (!hasSelectedProperty) {
        setMediaState({ status: 'idle', entries: [], message: '' })
        return
      }

      setMediaState({ status: 'loading', entries: [], message: '' })

      try {
        const library = await loadAdminMediaLibrary()

        if (cancelled) {
          return
        }

        const entries = getPropertyMediaEntries(library, selectedProperty)
        setMediaState({
          status: 'ready',
          entries,
          message: entries.length > 0 ? '' : 'No media library images found for this property.',
        })
      } catch (error) {
        if (!cancelled) {
          setMediaState({
            status: 'error',
            entries: [],
            message: error instanceof Error ? error.message : 'Unable to load property media.',
          })
        }
      }
    }

    loadPropertyMedia()

    return () => {
      cancelled = true
    }
  }, [hasSelectedProperty, selectedProperty])

  useEffect(() => {
    if (!selectedPropertySlug) {
      return
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadSummary(selectedPropertySlug, dateRange)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPropertySlug, includeHiddenPosts])

  function handlePropertyChange(slug) {
    clearSelectedVideo()
    setSelectedPropertySlug(slug)
    setComposeDraft(BLANK_COMPOSE_DRAFT)
    setComposeStatus({ state: 'idle', message: '' })
    setMetricsStatus({ state: 'idle', message: '' })
    setPostActionState({ postId: '', state: 'idle', message: '' })
    setEditingPostId('')
    setEditImageUrl('')
    setEditMessage('')
  }

  function handleDateRangeApply() {
    if (selectedPropertySlug) {
      loadSummary(selectedPropertySlug, dateRange)
    }
  }

  function handleMediaLibraryImageSelect(nextUrl) {
    clearSelectedVideo()
    setComposeDraft((current) => ({ ...current, imageUrl: String(nextUrl ?? '').trim(), videoUrl: '' }))
  }

  function clearSelectedVideo() {
    setSelectedVideo(null)
    if (videoInputRef.current) videoInputRef.current.value = ''
  }

  function handleVideoFileSelect(event) {
    const file = event.target.files?.[0]
    if (!file) return
    setSelectedVideo({ file, previewUrl: URL.createObjectURL(file), metadata: null, uploadedUrl: '' })
    setComposeDraft((current) => ({ ...current, imageUrl: '', videoUrl: '' }))
    setComposeStatus({ state: 'idle', message: '' })
  }

  function handlePlatformToggle(platform) {
    setComposeDraft((current) => ({
      ...current,
      platforms: { ...current.platforms, [platform]: !current.platforms[platform] },
    }))
  }

  async function handleComposeSubmit(event) {
    event.preventDefault()
    if (composeStatus.state === 'saving') return

    const selectedPlatforms = Object.entries(composeDraft.platforms)
      .filter(([, selected]) => selected)
      .map(([platform]) => platform)

    if (!composeDraft.message.trim()) {
      setComposeStatus({ state: 'error', message: 'Write a caption before publishing.' })
      return
    }

    if (selectedPlatforms.length === 0) {
      setComposeStatus({ state: 'error', message: 'Select at least one platform.' })
      return
    }

    if (!hasSelectedProperty) {
      setComposeStatus({ state: 'error', message: 'Select a property before publishing.' })
      return
    }

    if (selectedPlatforms.includes('instagram') && !composeDraft.imageUrl && !composeDraft.videoUrl.trim() && !selectedVideo) {
      setComposeStatus({ state: 'error', message: 'Instagram posts require an image or video.' })
      return
    }

    setComposeStatus({ state: 'saving', message: '' })

    try {
      const authToken = await getAdminIdToken()

      if (!authToken) {
        throw new Error('Sign in to publish social posts.')
      }

      let videoUrl = composeDraft.videoUrl.trim()
      if (selectedVideo) {
        videoUrl = selectedVideo.uploadedUrl || await uploadAdminSocialVideo(selectedVideo.file, selectedPropertySlug, {
          authToken,
          onProgress: (percent) => setComposeStatus({ state: 'saving', message: `Uploading video: ${percent}%` }),
        })
        setSelectedVideo((current) => current?.file === selectedVideo.file ? { ...current, uploadedUrl: videoUrl } : current)
        setComposeStatus({ state: 'saving', message: 'Publishing video. The social platforms may take a few minutes.' })
      }
      const post = await createAdminSocialPost(
        {
          propertySlug: selectedProperty?.slug ?? selectedPropertySlug,
          message: composeDraft.message,
          imageUrl: composeDraft.imageUrl,
          videoUrl,
          platforms: selectedPlatforms,
        },
        { authToken },
      )

      const failedPlatforms = (post?.platformResults ?? []).filter((result) => result.status !== 'published')

      setComposeStatus({
        state: failedPlatforms.length > 0 ? 'error' : 'success',
        message:
          failedPlatforms.length > 0
            ? failedPlatforms.map((result) => `${PLATFORM_LABELS[result.platform] || result.platform}: ${result.message}`).join(' ')
            : 'Post published.',
      })
      setComposeDraft(BLANK_COMPOSE_DRAFT)
      clearSelectedVideo()
      await loadSummary(selectedPropertySlug, dateRange)
    } catch (error) {
      setComposeStatus({ state: 'error', message: error instanceof Error ? error.message : 'Unable to publish this post.' })
    }
  }

  async function handleRefreshMetrics(postId) {
    setRefreshingPostId(postId)
    setMetricsStatus({ state: 'saving', message: '' })

    try {
      const authToken = await getAdminIdToken()

      if (!authToken) {
        throw new Error('Sign in to refresh metrics.')
      }

      await refreshAdminSocialPostMetrics(postId, { authToken })
      const updatedSummary = await loadSummary(selectedPropertySlug, dateRange)

      if (updatedSummary) {
        setMetricsStatus({ state: 'success', message: 'Metrics refreshed.' })
      }
    } catch (error) {
      setMetricsStatus({ state: 'error', message: error instanceof Error ? error.message : 'Unable to refresh metrics.' })
    } finally {
      setRefreshingPostId('')
    }
  }

  function handleStartEditPost(post) {
    setEditingPostId(post.id)
    setEditImageUrl(post.imageUrl || '')
    setEditMessage(post.message || '')
    setPostActionState({ postId: '', state: 'idle', message: '' })
  }

  function handleCancelEditPost() {
    setEditingPostId('')
    setEditImageUrl('')
    setEditMessage('')
  }

  async function runPostAction(post, action, callback) {
    setPostActionState({ postId: post.id, state: 'saving', message: '' })

    try {
      const authToken = await getAdminIdToken()

      if (!authToken) {
        throw new Error('Sign in to manage social posts.')
      }

      await callback(authToken)
      await loadSummary(selectedPropertySlug, dateRange)
      setPostActionState({ postId: '', state: 'success', message: action })
    } catch (error) {
      setPostActionState({
        postId: post.id,
        state: 'error',
        message: error instanceof Error ? error.message : 'Unable to update this social post.',
      })
    }
  }

  async function handleSaveEditPost(post) {
    const message = editMessage.trim()

    if (!message) {
      setPostActionState({ postId: post.id, state: 'error', message: 'Enter a caption before saving.' })
      return
    }

    await runPostAction(post, 'Post updated.', (authToken) => updateAdminSocialPost(post.id, { imageUrl: editImageUrl, message }, { authToken }))
    setEditingPostId('')
    setEditImageUrl('')
    setEditMessage('')
  }

  async function handleToggleHiddenPost(post) {
    const platforms = post.hidden ? [] : promptForPlatformAction(post, 'Hide')

    if (platforms === null) {
      return
    }

    await runPostAction(post, post.hidden ? 'Post unhidden.' : 'Post hidden.', (authToken) =>
      setAdminSocialPostHidden(post.id, !post.hidden, { authToken, platforms }),
    )
  }

  async function handleRetryPost(post) {
    if (!hasSelectedProperty) {
      setPostActionState({ postId: post.id, state: 'error', message: 'Select a property before retrying this post.' })
      return
    }

    await runPostAction(post, 'Incomplete platforms retried.', (authToken) =>
      retryAdminSocialPost(post.id, { propertySlug: selectedProperty.slug }, { authToken }),
    )
  }

  async function handleDeletePost(post) {
    const platforms = promptForPlatformAction(post, 'Delete')

    if (platforms === null) {
      return
    }

    const platformLabel = platforms.length > 0 ? ` and from ${platforms.join(', ')}` : ''

    if (!window.confirm(`Delete this post from the CMS log${platformLabel}?`)) {
      return
    }

    await runPostAction(post, 'Post deleted.', (authToken) => deleteAdminSocialPost(post.id, { authToken, platforms }))
  }

  async function handleHideExternalPost(post) {
    if (!hasSelectedProperty) {
      setPostActionState({ postId: post.id, state: 'error', message: 'Select a property before hiding this post.' })
      return
    }

    await runPostAction(post, 'External post hidden from CMS history.', (authToken) =>
      hideAdminExternalSocialPost(
        {
          propertySlug: selectedProperty.slug,
          platform: post.platform,
          externalId: post.externalId,
          message: post.message,
          imageUrl: post.imageUrl,
        },
        { authToken },
      ),
    )
  }

  const engagementCounts = summaryState.summary?.visitorEngagement?.counts ?? null
  const cmsPosts = summaryState.summary?.posts ?? []
  const relatedPosts = Array.isArray(summaryState.summary?.relatedPosts?.posts) ? summaryState.summary.relatedPosts.posts : []
  const suppressedExternalPostKeys = Array.isArray(summaryState.summary?.suppressedExternalPostKeys)
    ? summaryState.summary.suppressedExternalPostKeys
    : []
  const cmsExternalKeys = new Set(
    [
      ...suppressedExternalPostKeys,
      ...cmsPosts.flatMap((post) =>
        (Array.isArray(post.platformResults) ? post.platformResults : [])
          .map((result) => `${String(result.platform ?? '').trim().toLowerCase()}:${String(result.externalId ?? '').trim()}`)
          .filter((key) => !key.endsWith(':')),
      ),
    ],
  )
  const externalHistoryPosts = relatedPosts
    .filter((post) => {
      const key = `${String(post.platform ?? '').trim().toLowerCase()}:${String(post.externalId ?? '').trim()}`
      return !cmsExternalKeys.has(key)
    })
    .map(createExternalHistoryPost)
  const posts = [...cmsPosts, ...externalHistoryPosts].sort((left, right) => {
    const leftDate = left.createdAt || ''
    const rightDate = right.createdAt || ''
    return leftDate < rightDate ? 1 : leftDate > rightDate ? -1 : 0
  })
  const instagramNeedsImage = composeDraft.platforms.instagram && !composeDraft.imageUrl && !composeDraft.videoUrl.trim() && !selectedVideo
  const videoWarnings = getSocialVideoWarnings(selectedVideo?.file, selectedVideo?.metadata, composeDraft.platforms)
  const publishDisabled = composeStatus.state === 'saving' || !hasSelectedProperty || instagramNeedsImage

  return (
    <section className="admin-panel admin-panel--social">
      <div className="admin-panel-header">
        <h2>Social Media</h2>
      </div>

      {propertiesState.status === 'error' ? <p className="admin-feedback admin-feedback--error">{propertiesState.message}</p> : null}

      {connectionStatus && (!connectionStatus.facebookConfigured || !connectionStatus.instagramConfigured) ? (
        <p className="admin-feedback admin-feedback--warning">
          {!connectionStatus.facebookConfigured ? 'Facebook is not connected. ' : ''}
          {!connectionStatus.instagramConfigured ? 'Instagram is not connected. ' : ''}
          Set {connectionStatus.missingEnvVars.join(', ')} in Firebase config/secrets and redeploy to enable publishing.
        </p>
      ) : null}

      <div className="admin-editor admin-social-engagement">
        <div className="admin-editor-header">
          <label className="admin-field admin-social-property-select">
            <select
              aria-label="Property"
              disabled={propertiesState.status !== 'ready' || composeStatus.state === 'saving'}
              value={selectedPropertySlug}
              onChange={(event) => handlePropertyChange(event.target.value)}
            >
              {propertiesState.properties.map((property) => (
                <option key={property.slug} value={property.slug}>
                  {property.name || property.slug}
                </option>
              ))}
            </select>
          </label>
          <div className="admin-social-date-range">
            <input
              aria-label="Start date"
              type="date"
              value={dateRange.startDate}
              onChange={(event) => setDateRange((current) => ({ ...current, startDate: event.target.value }))}
            />
            <span>to</span>
            <input
              aria-label="End date"
              type="date"
              value={dateRange.endDate}
              onChange={(event) => setDateRange((current) => ({ ...current, endDate: event.target.value }))}
            />
            <button className="button-link button-link--ghost" onClick={handleDateRangeApply} type="button">
              Apply
            </button>
          </div>
        </div>

        {summaryState.status === 'loading' ? <p>Loading...</p> : null}
        {summaryState.status === 'error' ? <p className="admin-feedback admin-feedback--error">{summaryState.message}</p> : null}

        {USER_SHARE_ENGAGEMENT_VISIBLE && summaryState.status === 'ready' && engagementCounts ? (
          <>
            <dl className="admin-client-invoice-metrics admin-social-engagement-metrics">
              {ENGAGEMENT_METRIC_LABELS.map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>{formatNumber(engagementCounts[key])}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : null}
      </div>

      <form className="admin-editor admin-social-compose" onSubmit={handleComposeSubmit}>
        <div className="admin-editor-header">
          <h3>New Post</h3>
        </div>

        <div className="admin-field admin-field--full-width admin-social-platforms">
          <span>Platforms</span>
          <label className={connectionStatus && !connectionStatus.facebookConfigured ? 'admin-social-platform-disabled' : ''}>
            <input
              checked={composeDraft.platforms.facebook}
              disabled={connectionStatus ? !connectionStatus.facebookConfigured : true}
              type="checkbox"
              onChange={() => handlePlatformToggle('facebook')}
            />
            <PlatformIcon platform="facebook" />
            <span>Facebook {connectionStatus && !connectionStatus.facebookConfigured ? '(not connected)' : ''}</span>
          </label>
          <label className={connectionStatus && !connectionStatus.instagramConfigured ? 'admin-social-platform-disabled' : ''}>
            <input
              checked={composeDraft.platforms.instagram}
              disabled={connectionStatus ? !connectionStatus.instagramConfigured : true}
              type="checkbox"
              onChange={() => handlePlatformToggle('instagram')}
            />
            <PlatformIcon platform="instagram" />
            <span>Instagram {connectionStatus && !connectionStatus.instagramConfigured ? '(not connected)' : ''}</span>
          </label>
        </div>

        <label className="admin-field admin-field--full-width">
          <span>Caption</span>
          <textarea
            placeholder="Write a caption for this property..."
            rows={4}
            value={composeDraft.message}
            onChange={(event) => setComposeDraft((current) => ({ ...current, message: event.target.value }))}
          />
        </label>

        <div className="admin-field admin-field--full-width admin-social-media-library-field">
          <span>Image (or use a video below)</span>
          {mediaState.status === 'loading' ? <p className="admin-note">Loading property media...</p> : null}
          {mediaState.status === 'error' ? <p className="admin-feedback admin-feedback--error">{mediaState.message}</p> : null}
          {mediaState.status === 'ready' && mediaState.message ? <p className="admin-note">{mediaState.message}</p> : null}
          {mediaState.entries.length > 0 ? (
            <div className="admin-social-media-grid">
              <button
                className={`admin-social-media-tile admin-social-media-tile--none ${!composeDraft.imageUrl && !composeDraft.videoUrl && !selectedVideo ? 'admin-social-media-tile--selected' : ''}`}
                disabled={composeStatus.state === 'saving'}
                type="button"
                onClick={() => handleMediaLibraryImageSelect('')}
              >
                No media
              </button>
              {mediaState.entries.map((entry) => {
                const imageUrl = String(entry.managedUrl ?? '').trim()
                const isSelected = composeDraft.imageUrl === imageUrl
                const displayName = getMediaDisplayName(entry)

                return (
                  <button
                    aria-pressed={isSelected}
                    className={`admin-social-media-tile ${isSelected ? 'admin-social-media-tile--selected' : ''}`}
                    disabled={composeStatus.state === 'saving'}
                    key={entry.id || entry.storagePath || imageUrl}
                    title={displayName}
                    type="button"
                    onClick={() => handleMediaLibraryImageSelect(imageUrl)}
                  >
                    <img alt={entry.alt || displayName} loading="lazy" src={buildRemoteImageUrl(imageUrl, { width: 240, height: 180, mode: 'fit' }) || imageUrl} />
                    <span>{displayName}</span>
                  </button>
                )
              })}
            </div>
          ) : null}
          {instagramNeedsImage ? <p className="admin-feedback admin-feedback--error">Select an image or video before publishing to Instagram.</p> : null}
        </div>

        <label className="admin-field admin-field--full-width">
          <span>Video from your PC</span>
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*,.mp4,.mov,.m4v,.webm,.avi,.mkv"
            disabled={composeStatus.state === 'saving'}
            onChange={handleVideoFileSelect}
          />
          <span className="admin-note">MP4 or MOV with H.264/HEVC video and AAC audio works best. Your video uploads unchanged when you publish.</span>
        </label>
        {selectedVideo ? (
          <div className="admin-field admin-field--full-width">
            <p>{selectedVideo.file.name} ({(selectedVideo.file.size / 1000000).toFixed(1)} MB)</p>
            <video
              key={selectedVideo.previewUrl}
              aria-label="Selected video preview"
              controls
              preload="metadata"
              src={selectedVideo.previewUrl}
              style={{ maxWidth: '100%', maxHeight: '320px' }}
              onLoadedMetadata={(event) => {
                const { duration, videoWidth: width, videoHeight: height } = event.currentTarget
                const previewUrl = selectedVideo.previewUrl
                setSelectedVideo((current) => current?.previewUrl === previewUrl ? { ...current, metadata: { duration, width, height } } : current)
              }}
              onError={() => {
                const previewUrl = selectedVideo.previewUrl
                setSelectedVideo((current) => current?.previewUrl === previewUrl ? { ...current, metadata: { unreadable: true } } : current)
              }}
            />
            <button className="button-link button-link--ghost" type="button" disabled={composeStatus.state === 'saving'} onClick={clearSelectedVideo}>Remove video</button>
            {videoWarnings.length > 0 ? <div role="status" className="admin-note"><strong>Video warnings</strong><ul>{videoWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul><p>You can still try publishing this file. It will not be converted.</p></div> : null}
          </div>
        ) : null}

        {composeStatus.message ? (
          <p className={`admin-feedback admin-feedback--${composeStatus.state === 'success' ? 'idle' : composeStatus.state}`}>
            {composeStatus.message}
          </p>
        ) : null}

        <button className="button-link button-link--primary" disabled={publishDisabled} type="submit">
          {composeStatus.state === 'saving' ? 'Publishing...' : 'Publish'}
        </button>
      </form>

      <div className="admin-editor admin-social-post-history">
        <div className="admin-editor-header">
          <h3>Posts</h3>
          <label className="admin-social-include-hidden">
            <input
              checked={includeHiddenPosts}
              type="checkbox"
              onChange={(event) => setIncludeHiddenPosts(event.target.checked)}
            />
            Include hidden
          </label>
        </div>

        {metricsStatus.message ? (
          <p className={`admin-feedback admin-feedback--${metricsStatus.state === 'success' ? 'idle' : metricsStatus.state}`}>
            {metricsStatus.message}
          </p>
        ) : null}

        {postActionState.message ? (
          <p className={`admin-feedback admin-feedback--${postActionState.state === 'error' ? 'error' : 'idle'}`}>
            {postActionState.message}
          </p>
        ) : null}

        {summaryState.summary?.relatedPosts?.status === 'unavailable' ? (
          <p className="admin-feedback admin-feedback--warning">{summaryState.summary.relatedPosts.message}</p>
        ) : null}

        {posts.length === 0 ? (
          <p className="admin-social-empty">No posts yet for this property.</p>
        ) : (
          <ul className="admin-social-post-list">
            {posts.map((post) => (
              <SocialPostCard
                actionPostId={postActionState.postId}
                editImageUrl={editImageUrl}
                editMessage={editMessage}
                editing={editingPostId === post.id}
                key={post.id}
                mediaEntries={mediaState.entries}
                onCancelEdit={handleCancelEditPost}
                onDeletePost={handleDeletePost}
                onEditImageChange={setEditImageUrl}
                onEditMessageChange={setEditMessage}
                onHideExternalPost={handleHideExternalPost}
                onRefreshMetrics={handleRefreshMetrics}
                onRetryPost={handleRetryPost}
                onSaveEdit={handleSaveEditPost}
                onStartEdit={handleStartEditPost}
                onToggleHidden={handleToggleHiddenPost}
                post={post}
                refreshingPostId={refreshingPostId}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
