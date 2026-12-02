import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAdminSession } from '../lib/useAdminSession'
import { signInAdminWithGoogle } from '../lib/adminAuth'
import { directoryRequest } from './api'
import { linksDraftSnapshot } from './editorState'
import { defaultCategories, categoryImage, categoryBackground, categoryInk, categoryLayoutId, categoryPageTypeOptions, categoryColorPresets } from './categoryConfig'
import { LinksImageField } from './LinksImageField'
import { LinksNewCategoryDialog } from './LinksNewCategoryDialog'
import { informationSectionFor, informationSections } from './informationSections'
import './editor.css'
import './homepageCard.css'

export function LinksEditor({ contextTarget = null, actionsTarget = null }) {
  const session = useAdminSession({ immediate: true })
  const [document, setDocument] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [saveStatus, setSaveStatus] = useState('idle')
  const [conflict, setConflict] = useState(false)
  const requestInFlight = useRef(false)
  const [newCategoryOpen, setNewCategoryOpen] = useState(false)
  const draggedCategory = useRef('')
  const [savedDocument, setSavedDocument] = useState(null)
  const dirty = linksDraftSnapshot(document) !== linksDraftSnapshot(savedDocument)
  const pendingPublication = document?.publication?.hasUnpublishedChanges === true
  const categories = document?.categories ?? defaultCategories
  const [category, setCategory] = useState('car-rentals')
  const currentCategory = categories.find((item) => item.id === category)
  const activeListingLayout = categoryLayoutId(currentCategory.listingLayout || currentCategory.layout)
  const isInformationCategory = activeListingLayout === 'information'
  const [informationCategory, setInformationCategory] = useState(informationSections[0])
  const informationCategories = [...new Set([
    ...(isInformationCategory && currentCategory.sections?.length ? currentCategory.sections : informationSections),
    ...((document?.entries || []).filter((entry) => entry.category === category).map(informationSectionFor)),
  ])]
  const activeInformationCategory = informationCategories.includes(informationCategory) ? informationCategory : informationCategories[0] || ''
  useEffect(() => {
    if (!session.user) return
    let cancelled = false
    directoryRequest({ admin: true }).then((data) => { if (!cancelled) {
      const loaded = { ...data, categories: data.categories ?? defaultCategories }
      setSavedDocument(structuredClone(loaded))
      setDocument(loaded)
    } })
      .catch((error) => { if (!cancelled) setMessage(error.message) })
    return () => { cancelled = true }
  }, [session.user])
  useEffect(() => {
    if (!dirty) return
    const warn = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  async function act(callback, status = 'saving') {
    if (requestInFlight.current) return
    requestInFlight.current = true
    setBusy(true); setSaveStatus(status); setMessage('')
    try { await callback(); setSaveStatus('idle'); setConflict(false) } catch (error) { setSaveStatus('error'); if (error.status === 409) setConflict(true); setMessage(error.message) } finally { requestInFlight.current = false; setBusy(false) }
  }
  function updateCategory(patch) {
    setDocument({ ...document, categories: categories.map((item) => item.id === category ? { ...item, ...patch } : item) })
  }
  function toggleCategoryVisibility(id) {
    setDocument({...document, categories: categories.map((item) => item.id === id ? {...item, visible: !item.visible} : item)})
  }
  function addCategory({label, listingLayout}) {
    const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)
    let id = base
    for (let suffix = 2; categories.some((item) => item.id === id); suffix++) id = `${base}-${suffix}`
    const item = {id, label, visible: true, style: 'paper', column: categories.length % 3, layout: 'information', listingLayout, sections: [], card: {title: label, subtitle: '', imageUrl: '', imageKey: ''}, header: {title: label, subtitle: '', imageUrl: '', imageKey: ''}}
    setDocument({...document, categories: [...categories, item]}); setCategory(id); setNewCategoryOpen(false)
  }
  function addInformationCategory() {
    const requestedName = window.prompt('New resource group name')
    if (requestedName == null) return
    const name = requestedName.trim()
    if (!name) { setMessage('Enter a resource group name.'); return }
    if (informationCategories.some((item) => item.toLowerCase() === name.toLowerCase())) { setMessage('That resource group already exists.'); return }
    updateCategory({sections: [...informationCategories, name]})
    setInformationCategory(name)
  }
  function update(entries) { setDocument({ ...document, entries }) }
  function updateSettings(settings) { setDocument({ ...document, settings }) }
  const settings = { excludedSharedIds: [], order: [], ...document?.settings }
  const shared = document?.sharedEntries || []
  const editorOrder = new Map(settings.order.map((id, index) => [id, index]))
  const editorOrdered = [...shared, ...(document?.entries || [])]
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (editorOrder.get(a.entry.id) ?? Number.MAX_SAFE_INTEGER) - (editorOrder.get(b.entry.id) ?? Number.MAX_SAFE_INTEGER) || a.index - b.index)
    .map(({ entry }) => entry)
  const sharedIds = new Set(shared.map((entry) => entry.id))
  const categoryEntries = editorOrdered.filter((entry) => entry.category === category && (!isInformationCategory || informationSectionFor(entry) === activeInformationCategory))
  function moveEntry(id, direction) {
    const categoryOrder = editorOrdered.filter((entry) => entry.category === category && (!isInformationCategory || informationSectionFor(entry) === activeInformationCategory))
    const position = categoryOrder.findIndex((entry) => entry.id === id)
    const neighbor = categoryOrder[position + direction]
    if (!neighbor) return
    const order = editorOrdered.map((entry) => entry.id)
    const first = order.indexOf(id)
    const second = order.indexOf(neighbor.id)
    ;[order[first], order[second]] = [order[second], order[first]]
    updateSettings({ ...settings, order })
  }
  function moveHomepageCategory(categoryId, targetColumn, beforeId = '') {
    const moving = categories.find((item) => item.id === categoryId)
    if (!moving || moving.id === beforeId) return
    const remaining = categories.filter((item) => item.id !== categoryId)
    const moved = { ...moving, column: targetColumn }
    let insertionIndex = beforeId ? remaining.findIndex((item) => item.id === beforeId && item.column === targetColumn) : -1
    if (insertionIndex < 0) {
      const lastTargetIndex = remaining.reduce((last, item, index) => item.column === targetColumn ? index : last, -1)
      insertionIndex = lastTargetIndex < 0 ? remaining.length : lastTargetIndex + 1
    }
    const nextCategories = [...remaining]
    nextCategories.splice(insertionIndex, 0, moved)
    setDocument({ ...document, categories: nextCategories })
  }
  async function save(publish) {
    if (document.readOnly || (publish ? dirty || !pendingPublication : !dirty)) return
    const synchronizedCategories = categories.map((item) => ({ ...item, header: { ...item.card } }))
    const body = publish ? { revision: document.revision, publish: true } : { entries: document.entries, categories: synchronizedCategories, settings, revision: document.revision, publish: false }
    const data = await directoryRequest({ admin: true, body })
    const saved = { ...document, ...data }
    setSavedDocument(structuredClone(saved))
    setDocument(saved); setMessage(publish ? 'Published St. John Links live.' : 'Draft saved. The public website is unchanged.')
  }

  async function loadLatest() {
    const data = await directoryRequest({admin: true})
    const loaded = {...data, categories: data.categories ?? defaultCategories}
    setSavedDocument(structuredClone(loaded))
    setDocument(loaded)
    if (!loaded.categories.some((item) => item.id === category)) setCategory(loaded.categories[0].id)
    setNewCategoryOpen(false)
    draggedCategory.current = ''
    setMessage('Latest saved Links draft loaded.')
  }
  function discardChanges() {
    if (busy || !dirty || !savedDocument) return
    if (!window.confirm('Discard all unsaved Links changes and return to the last saved draft?')) return
    const restored = structuredClone(savedDocument)
    if (!restored.categories.some((item) => item.id === category)) setCategory(restored.categories[0].id)
    setDocument(restored)
    setNewCategoryOpen(false)
    draggedCategory.current = ''
    setSaveStatus('idle')
    setMessage('Unsaved changes discarded. The last saved draft has been restored.')
  }
  const headerActions = document && <>
    <div className="admin-page-editor-heading-tool-group admin-page-editor-heading-tool-group--page">
      <a className="button-link button-link--ghost admin-action" href="https://stjohnlinks.com/" target="_blank" rel="noopener noreferrer">View on site</a>
    </div>
    <div className="admin-page-editor-heading-save-actions">
      <span className="admin-chip">{pendingPublication ? 'Draft saved' : 'Live version current'}</span>
      {dirty && <button aria-label="Discard changes" title="Discard unsaved changes" className="button-link button-link--ghost admin-action" type="button" disabled={busy} onClick={discardChanges}>Reset</button>}
      {(pendingPublication || saveStatus === 'publishing') && <button className="button-link button-link--secondary admin-submit" type="button" disabled={busy || document.readOnly || dirty} title={dirty ? 'Save the draft before publishing it live.' : 'Publish the saved draft live.'} onClick={() => act(() => save(true), 'publishing')}>{saveStatus === 'publishing' ? 'Publishing...' : 'Publish draft'}</button>}
      {(dirty || saveStatus === 'saving') && <button className="button-link button-link--primary admin-submit" type="button" disabled={busy || document.readOnly || !dirty} onClick={() => act(() => save(false))}>{saveStatus === 'saving' ? 'Saving...' : 'Save draft'}</button>}
    </div>
  </>
  return <section className="links-editor" aria-label="St. John Links editor">
    {message && <p role={saveStatus === 'error' ? 'alert' : 'status'} className={`admin-feedback admin-feedback--${saveStatus === 'publishing' ? 'saving' : saveStatus}`}>{message}</p>}
    {conflict && <button className="button-link button-link--secondary admin-action" type="button" disabled={busy} onClick={() => act(loadLatest, 'loading')}>Load latest version</button>}
    {newCategoryOpen && <LinksNewCategoryDialog onCreate={addCategory} onClose={() => setNewCategoryOpen(false)} />}
    {contextTarget && document && createPortal(<label className="admin-field admin-selector-field"><span className="visually-hidden">Links category</span><select aria-label="Links category" disabled={busy} value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>, contextTarget)}
    {actionsTarget ? createPortal(headerActions, actionsTarget) : <div className="links-editor-actions">{headerActions}</div>}
    {session.status === 'loading' ? <p>Checking sign-in…</p> : !session.user ? <button disabled={busy} onClick={() => act(signInAdminWithGoogle)}>Sign in with Google</button> : <>
      {!document ? <p>Loading directory…</p> : <>
        {document.readOnly && <p role="status">Shared content is available for read-only review. Deploy the updated directory API before saving exclusions, order, or Links-only entries.</p>}
        <fieldset className="links-editor-category-settings" disabled={busy || document.readOnly}>
          <div className="links-category-controls">
            <label className="links-category-name-control"><span>Category name</span><input maxLength={80} value={currentCategory.label} onChange={(event) => updateCategory({label: event.target.value})} /></label>
            <label className="links-editor-checkbox"><input type="checkbox" checked={currentCategory.visible} onChange={(event) => updateCategory({visible: event.target.checked})} />Show category on the website</label>
            <label className="links-listing-layout-control"><span>Page type</span><select aria-label="Page type" value={activeListingLayout} onChange={(event) => updateCategory({listingLayout: event.target.value})}>{categoryPageTypeOptions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
            <button type="button" onClick={() => updateCategory({color: '', backgroundColor: ''})}>Reset colors</button>

            <button aria-label="Add category" className="links-editor-add-category" title="Add category" type="button" onClick={() => setNewCategoryOpen(true)} disabled={busy || document.readOnly || categories.length >= 100}>+</button>
          </div>
          <div className="links-preset-palettes">
            {[{label: 'Heading', field: 'color', tone: 'heading'}, {label: 'Background', field: 'backgroundColor', tone: 'background'}].map(({label, field, tone}) => <div className="links-preset-row" role="group" aria-label={`${label} color presets`} key={field}>
              <span>{label} presets</span>
              {categoryColorPresets.map((preset) => <button type="button" className="links-color-swatch" key={preset.label} aria-label={`${preset.label} ${label.toLowerCase()}`} title={`${preset.label} (${preset[tone]})`} aria-pressed={(tone === 'heading' ? categoryInk(currentCategory) : categoryBackground(currentCategory)).toLowerCase() === preset[tone]} style={{backgroundColor: preset[tone]}} onClick={() => updateCategory({[field]: preset[tone]})} />)}
              <label className="links-color-control" title={`Choose any custom ${label.toLowerCase()} color`}>
                <span>Custom {label.toLowerCase()} color</span>
                <input aria-label={`${label} color`} type="color" value={tone === 'heading' ? categoryInk(currentCategory) : categoryBackground(currentCategory)} onChange={(event) => updateCategory({[field]: event.target.value})} />
              </label>
            </div>)}
          </div>
          <p className="links-visibility-note">Hide a card to remove it and its page links from the public site after publishing. Hidden cards stay here so you can show them again.</p>
          <div aria-label="Homepage grid" className="links-homepage-editor" role="group">
            <div className="links-homepage-editor-grid links-grid">
              {[0,1,2].map((column) => {
                const projected = categories.filter((item) => item.column === column)
                return <div
                  aria-label={`Homepage column ${column + 1}`}
                  className="links-column links-homepage-column"
                  key={column}
                  onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move' }}
                  onDrop={(event) => { event.preventDefault(); moveHomepageCategory(event.dataTransfer.getData('text/plain') || draggedCategory.current, column); draggedCategory.current = '' }}
                  role="group"
                >
                  <div className="links-homepage-column-cards">{projected.map((item) => {
                    const selected = item.id === currentCategory.id
                    const template = categoryLayoutId(item.layout)
                    const dragStart = (event) => { draggedCategory.current = item.id; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', item.id) }
                    const dropBefore = (event) => { event.preventDefault(); event.stopPropagation(); moveHomepageCategory(event.dataTransfer.getData('text/plain') || draggedCategory.current, column, item.id); draggedCategory.current = '' }
                    if (selected) return <div
                      className={`links-card-live-preview links-ad links-ad--${template} links-home-card links-home-card--${template} is-current${item.visible ? '' : ' is-hidden'}`}
                      key={item.id}
                      onDragOver={(event) => { event.preventDefault(); event.stopPropagation() }}
                      onDrop={dropBefore}
                      style={{'--links-card-color': categoryInk(item), backgroundColor: categoryBackground(item)}}
                    >
                      <button aria-label={`Drag ${item.label}`} className="links-card-drag-handle" draggable onDragEnd={() => { draggedCategory.current = '' }} onDragStart={dragStart} type="button">↕</button>
                      <button aria-label={`${item.visible ? 'Hide' : 'Show'} ${item.label} card`} className="links-card-visibility-toggle" type="button" title={item.visible ? 'Hide this card and its page links when published' : 'Show this card and its page links when published'} onClick={(event) => { event.stopPropagation(); toggleCategoryVisibility(item.id) }}>{item.visible ? 'Hide card' : 'Show card'}</button>
                      <p className="links-ad-category" style={{backgroundColor: categoryInk(item)}}>{item.label}</p>
                      <LinksImageField label="Card image" preview value={item.card.imageUrl} fallback={categoryImage(item)?.src} onChange={(imageUrl) => updateCategory({card: {...item.card, imageUrl}})} />
                      <div className="links-card-live-copy">
                        <input aria-label="Card title" className="links-card-title-input" maxLength={120} value={item.card.title} onChange={(event) => updateCategory({card: {...item.card, title: event.target.value}})} />
                        <input aria-label="Card subtitle" className="links-card-subtitle-input" maxLength={600} value={item.card.subtitle} onChange={(event) => updateCategory({card: {...item.card, subtitle: event.target.value}})} />
                      </div>
                    </div>
                    return <div
                      style={{backgroundColor: categoryBackground(item)}}
                      className={`links-ad links-ad--${template} links-home-card links-home-card--${template}${item.visible ? '' : ' is-hidden'}`}
                      draggable
                      key={item.id}
                      onClick={() => setCategory(item.id)}
                      onDragEnd={() => { draggedCategory.current = '' }}
                      onDragOver={(event) => { event.preventDefault(); event.stopPropagation() }}
                      onDragStart={dragStart}
                      onDrop={dropBefore}
                    >
                      <button aria-label={`Edit ${item.label}`} className="links-card-edit-toggle" type="button" onClick={(event) => { event.stopPropagation(); setCategory(item.id) }}>Edit</button>
                      <button aria-label={`${item.visible ? 'Hide' : 'Show'} ${item.label} card`} className="links-card-visibility-toggle" type="button" title={item.visible ? 'Hide this card and its page links when published' : 'Show this card and its page links when published'} onClick={(event) => { event.stopPropagation(); toggleCategoryVisibility(item.id) }}>{item.visible ? 'Hide card' : 'Show card'}</button>
                      <p className="links-ad-category" style={{backgroundColor: categoryInk(item)}}>{item.label}</p>
                      {categoryImage(item) && <img alt={categoryImage(item).alt} className="links-category-photo" src={categoryImage(item).src} />}
                      <h3>{item.card.title}</h3><p>{item.card.subtitle}</p>
                    </div>
                  })}</div>
                </div>
              })}
            </div>
          </div>
        </fieldset>
        <fieldset aria-label={`${currentCategory.label}${isInformationCategory ? ` — ${activeInformationCategory}` : ''} links`} className="links-directory-list" disabled={busy || document.readOnly}>
          <div className="links-directory-list-toolbar">
            <strong>{currentCategory.label} links</strong>
            {isInformationCategory && <><select aria-label="Resource group" value={activeInformationCategory} onChange={(event) => setInformationCategory(event.target.value)}>{informationCategories.map((section) => <option key={section}>{section}</option>)}</select><button aria-label="Add resource group" title="Add resource group" type="button" onClick={addInformationCategory}>+ Group</button></>}
            <span>Order, include, and edit links in one list.</span>
            <button aria-label={`Add ${isInformationCategory ? activeInformationCategory : currentCategory.label} link`} type="button" onClick={() => update([...document.entries, { id: crypto.randomUUID(), title: '', url: '', section: isInformationCategory ? activeInformationCategory : '', description: '', imageUrl: '', category, published: false, phones: [], email: '', location: '' }])}>+ Add link</button>
          </div>
          {document.importedAt && <p>Imported records with unresolved destinations remain unchecked for review.</p>}
          <div className="links-directory-rows">
            {categoryEntries.map((entry, index) => {
              const isShared = sharedIds.has(entry.id)
              const title = (entry.title || '').trim() || 'New link'
              const updateEntry = (patch) => update(document.entries.map((item) => item.id === entry.id ? { ...item, ...patch } : item))
              return <section className={`links-directory-row links-directory-row--${isShared ? 'shared' : 'own'}`} key={entry.id} aria-label={`Link: ${title}`}>
                <div className="links-directory-order">
                  <span aria-label={`Position ${index + 1}`}>{index + 1}</span>
                  <button aria-label={`Move ${title} up`} disabled={index === 0} onClick={() => moveEntry(entry.id, -1)} type="button">↑</button>
                  <button aria-label={`Move ${title} down`} disabled={index === categoryEntries.length - 1} onClick={() => moveEntry(entry.id, 1)} type="button">↓</button>
                </div>
                <input
                  aria-label={`Include ${title}`}
                  className="links-directory-include"
                  type="checkbox"
                  checked={isShared ? !settings.excludedSharedIds.includes(entry.id) : Boolean(entry.published)}
                  onChange={(event) => isShared
                    ? updateSettings({
                      ...settings,
                      excludedSharedIds: event.target.checked
                        ? settings.excludedSharedIds.filter((id) => id !== entry.id)
                        : [...new Set([...settings.excludedSharedIds, entry.id])],
                    })
                    : updateEntry({ published: event.target.checked })}
                />
                {isShared ? <div className="links-directory-shared-content">
                  <strong>{title}</strong>
                  <span>{entry.description}</span>
                  <span>{entry.location || '—'}</span>
                  <span>{entry.phones?.length > 0 ? entry.phones.join(' · ') : '—'}</span>
                  {entry.url ? <a href={entry.url} target="_blank" rel="noopener noreferrer">{entry.url}</a> : <span>—</span>}
                  <small>Shared from {entry.sourceLabel}</small>
                </div> : <div className="links-directory-edit-fields">
                  {['title', 'url', 'description', 'location', 'email'].map((field) => <input key={field} aria-label={`${title} ${field === 'title' ? 'name' : field}`} title={({ title: 'Name', url: 'Website URL', description: 'Description', location: 'Location', email: 'Email' })[field]} type={field === 'url' ? 'url' : field === 'email' ? 'email' : 'text'} maxLength={({ title: 120, description: 600, location: 240, email: 200 })[field] || 2000} value={entry[field] || ''} onChange={(event) => updateEntry({ [field]: event.target.value })} />)}
                  {isInformationCategory && <select aria-label={`${title} resource group`} title="Resource group" value={informationSectionFor(entry)} onChange={(event) => updateEntry({section: event.target.value})}>{informationCategories.map((section) => <option key={section}>{section}</option>)}</select>}
                  <LinksImageField hideLabel label={`Image for ${title.toLowerCase()}`} value={entry.imageUrl} onChange={(imageUrl) => updateEntry({imageUrl})} />
                  <input aria-label={`${title} phone numbers`} title="Phone numbers" value={(entry.phones || []).join(', ')} onChange={(event) => updateEntry({ phones: event.target.value.split(',').map((phone) => phone.trim()).filter(Boolean) })} />
                  <button className="links-directory-remove" type="button" onClick={() => { if (window.confirm(`Remove ${entry.title || 'this entry'} from the draft?`)) update(document.entries.filter((item) => item.id !== entry.id)) }}>Remove</button>
                </div>}
              </section>
            })}
            {categoryEntries.length === 0 && <p>No links in this category. Use Add link to create one.</p>}
          </div>
        </fieldset>

      </>}
    </>}

  </section>
}
