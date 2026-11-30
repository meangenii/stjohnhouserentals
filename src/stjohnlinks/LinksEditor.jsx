import { useEffect, useRef, useState } from 'react'
import { useAdminSession } from '../lib/useAdminSession'
import { signInAdminWithGoogle } from '../lib/adminAuth'
import { directoryRequest } from './api'
import { defaultCategories, categoryImage, categoryInk, categoryLayoutId, categoryLayoutOptions, categoryStyleColors } from './categoryConfig'
import { LinksImageField } from './LinksImageField'
import { informationSectionFor, informationSections } from './informationSections'
import './editor.css'
import './homepageCard.css'

export function LinksEditor() {
  const session = useAdminSession({ immediate: true })
  const [document, setDocument] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [dirty, setDirty] = useState(false)
  const draggedCategory = useRef('')
  const categories = document?.categories ?? defaultCategories
  const [category, setCategory] = useState('car-rentals')
  const currentCategory = categories.find((item) => item.id === category)
  const activeLayout = categoryLayoutId(currentCategory.layout)
  const [informationCategory, setInformationCategory] = useState(informationSections[0])
  const informationCategories = [...new Set([
    ...(currentCategory?.id === 'information' && currentCategory.sections?.length ? currentCategory.sections : informationSections),
    ...((document?.entries || []).filter((entry) => entry.category === 'information').map(informationSectionFor)),
  ])]
  const activeInformationCategory = informationCategories.includes(informationCategory) ? informationCategory : informationCategories[0] || ''
  useEffect(() => {
    if (!session.user) return
    let cancelled = false
    directoryRequest({ admin: true }).then((data) => { if (!cancelled) { setDocument({ ...data, categories: data.categories ?? defaultCategories }); setDirty(false) } })
      .catch((error) => { if (!cancelled) setMessage(error.message) })
    return () => { cancelled = true }
  }, [session.user])
  useEffect(() => {
    if (!dirty) return
    const warn = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  async function act(callback) {
    setBusy(true); setMessage('')
    try { await callback() } catch (error) { setMessage(error.message) } finally { setBusy(false) }
  }
  function updateCategory(patch) {
    setDocument({ ...document, categories: categories.map((item) => item.id === category ? { ...item, ...patch } : item) }); setDirty(true)
  }
  function addCategory() {
    const requestedName = window.prompt('New category name')
    if (requestedName == null) return
    const label = requestedName.trim()
    if (!label) { setMessage('Enter a category name.'); return }
    const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)
    if (!/^[a-z]/.test(base)) { setMessage('Start the category name with a letter.'); return }
    let id = base
    for (let suffix = 2; categories.some((item) => item.id === id); suffix++) id = `${base}-${suffix}`
    const item = {id, label, visible: true, style: 'paper', column: categories.length % 3, layout: 'information', sections: [], card: {title: label, subtitle: '', imageUrl: '', imageKey: ''}, header: {title: label, subtitle: '', imageUrl: '', imageKey: ''}}
    setDocument({...document, categories: [...categories, item]}); setCategory(id); setDirty(true)
  }
  function addInformationCategory() {
    const requestedName = window.prompt('New Information category name')
    if (requestedName == null) return
    const name = requestedName.trim()
    if (!name) { setMessage('Enter an Information category name.'); return }
    if (informationCategories.some((item) => item.toLowerCase() === name.toLowerCase())) { setMessage('That Information category already exists.'); return }
    updateCategory({sections: [...informationCategories, name]})
    setInformationCategory(name)
  }
  function update(entries) { setDocument({ ...document, entries }); setDirty(true) }
  function updateSettings(settings) { setDocument({ ...document, settings }); setDirty(true) }
  const settings = { excludedSharedIds: [], order: [], ...document?.settings }
  const shared = document?.sharedEntries || []
  const editorOrder = new Map(settings.order.map((id, index) => [id, index]))
  const editorOrdered = [...shared, ...(document?.entries || [])]
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (editorOrder.get(a.entry.id) ?? Number.MAX_SAFE_INTEGER) - (editorOrder.get(b.entry.id) ?? Number.MAX_SAFE_INTEGER) || a.index - b.index)
    .map(({ entry }) => entry)
  const sharedIds = new Set(shared.map((entry) => entry.id))
  const categoryEntries = editorOrdered.filter((entry) => entry.category === category && (category !== 'information' || informationSectionFor(entry) === activeInformationCategory))
  function moveEntry(id, direction) {
    const categoryOrder = editorOrdered.filter((entry) => entry.category === category && (category !== 'information' || informationSectionFor(entry) === activeInformationCategory))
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
    setDocument({ ...document, categories: nextCategories }); setDirty(true)
  }
  async function save(publish) {
    const synchronizedCategories = categories.map((item) => ({ ...item, header: { ...item.card } }))
    const data = await directoryRequest({ admin: true, body: { entries: document.entries, categories: synchronizedCategories, settings, revision: document.revision, publish } })
    setDocument({ ...document, ...data }); setDirty(false); setMessage(publish ? 'St. John Links published.' : 'Draft saved. The public website is unchanged.')
  }
  return <section className="links-editor" aria-label="St. John Links editor">
    {session.status === 'loading' ? <p>Checking sign-in…</p> : !session.user ? <button disabled={busy} onClick={() => act(signInAdminWithGoogle)}>Sign in with Google</button> : <>
      {!document ? <p>Loading directory…</p> : <>
        {document.readOnly && <p role="status">Shared content is available for read-only review. Deploy the updated directory API before saving exclusions, order, or Links-only entries.</p>}
        <fieldset className="links-editor-category-settings" disabled={busy || document.readOnly}>
          <div className="links-category-controls">
            <label className="links-category-name-control"><span>Category name</span><input maxLength={80} value={currentCategory.label} onChange={(event) => updateCategory({label: event.target.value})} /></label>
            <label className="links-editor-checkbox"><input type="checkbox" checked={currentCategory.visible} onChange={(event) => updateCategory({visible: event.target.checked})} />Show category on the website</label>
            <label className="links-layout-control"><span>Layout</span><select value={activeLayout} onChange={(event) => updateCategory({layout: event.target.value})}>{categoryLayoutOptions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
              <details className="links-color-menu">
                <summary aria-label="Choose card color"><span className="links-color-current" style={{backgroundColor: categoryInk(currentCategory)}} /><span>Color</span></summary>
                <div aria-label="Color palette" className="links-color-options" role="group">
                  {categoryStyleColors.map((option) => <button
                    aria-label={`${option.label} preset`}
                    aria-pressed={!currentCategory.color && option.styles.includes(currentCategory.style)}
                    className="links-color-swatch"
                    key={option.style}
                    onClick={() => updateCategory({style: option.style, color: ''})}
                    style={{backgroundColor: option.color}}
                    title={`${option.label} preset`}
                    type="button"
                  />)}
                  <label className="links-custom-color-button" title="Custom color">
                    <span aria-hidden="true">✦</span><span>Custom</span>
                    <input aria-label="Custom color" onChange={(event) => updateCategory({color: event.target.value})} type="color" value={currentCategory.color || categoryInk(currentCategory)} />
                  </label>
                </div>
              </details>
            <button aria-label="Add category" className="links-editor-add-category" title="Add category" type="button" onClick={addCategory} disabled={busy || document.readOnly || categories.length >= 100}>+</button>
          </div>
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
                      style={{'--links-card-color': categoryInk(item)}}
                    >
                      <button aria-label={`Drag ${item.label}`} className="links-card-drag-handle" draggable onDragEnd={() => { draggedCategory.current = '' }} onDragStart={dragStart} type="button">↕</button>
                      <p className="links-ad-category" style={{backgroundColor: categoryInk(item)}}>{item.label}</p>
                      <LinksImageField label="Card image" preview value={item.card.imageUrl} fallback={categoryImage(item)?.src} onChange={(imageUrl) => updateCategory({card: {...item.card, imageUrl}})} />
                      <div className="links-card-live-copy">
                        <input aria-label="Card title" className="links-card-title-input" maxLength={120} value={item.card.title} onChange={(event) => updateCategory({card: {...item.card, title: event.target.value}})} />
                        <input aria-label="Card subtitle" className="links-card-subtitle-input" maxLength={600} value={item.card.subtitle} onChange={(event) => updateCategory({card: {...item.card, subtitle: event.target.value}})} />
                      </div>
                    </div>
                    return <div
                      aria-label={`Edit ${item.label}`}
                      className={`links-ad links-ad--${template} links-home-card links-home-card--${template}${item.visible ? '' : ' is-hidden'}`}
                      draggable
                      key={item.id}
                      onClick={() => setCategory(item.id)}
                      onDragEnd={() => { draggedCategory.current = '' }}
                      onDragOver={(event) => { event.preventDefault(); event.stopPropagation() }}
                      onDragStart={dragStart}
                      onDrop={dropBefore}
                      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setCategory(item.id) } }}
                      role="button"
                      tabIndex="0"
                    >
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
        <fieldset aria-label={`${currentCategory.label}${category === 'information' ? ` — ${activeInformationCategory}` : ''} links`} className="links-directory-list" disabled={busy || document.readOnly}>
          <div className="links-directory-list-toolbar">
            <strong>{currentCategory.label} links</strong>
            {category === 'information' && <><select aria-label="Information category" value={activeInformationCategory} onChange={(event) => setInformationCategory(event.target.value)}>{informationCategories.map((section) => <option key={section}>{section}</option>)}</select><button aria-label="Add Information category" title="Add Information category" type="button" onClick={addInformationCategory}>+ Category</button></>}
            <span>Order, include, and edit links in one list.</span>
            <button aria-label={`Add ${category === 'information' ? activeInformationCategory : currentCategory.label} link`} type="button" onClick={() => update([...document.entries, { id: crypto.randomUUID(), title: '', url: '', section: category === 'information' ? activeInformationCategory : '', description: '', imageUrl: '', category, published: false, phones: [], email: '', location: '' }])}>+ Add link</button>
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
                  {category === 'information' && <select aria-label={`${title} information category`} title="Information category" value={informationSectionFor(entry)} onChange={(event) => updateEntry({section: event.target.value})}>{informationCategories.map((section) => <option key={section}>{section}</option>)}</select>}
                  <LinksImageField hideLabel label={`Image for ${title.toLowerCase()}`} value={entry.imageUrl} onChange={(imageUrl) => updateEntry({imageUrl})} />
                  <input aria-label={`${title} phone numbers`} title="Phone numbers" value={(entry.phones || []).join(', ')} onChange={(event) => updateEntry({ phones: event.target.value.split(',').map((phone) => phone.trim()).filter(Boolean) })} />
                  <button className="links-directory-remove" type="button" onClick={() => { if (window.confirm(`Remove ${entry.title || 'this entry'} from the draft?`)) update(document.entries.filter((item) => item.id !== entry.id)) }}>Remove</button>
                </div>}
              </section>
            })}
            {categoryEntries.length === 0 && <p>No links in this category. Use Add link to create one.</p>}
          </div>
        </fieldset>
        <div className="links-editor-actions"><button disabled={busy || document.readOnly || !dirty} onClick={() => act(() => save(false))}>Save draft</button><button disabled={busy || document.readOnly} onClick={() => { if (window.confirm('Publish this directory to stjohnlinks.com?')) act(() => save(true)) }}>Publish directory</button><span>{busy ? 'Saving…' : dirty ? 'Unsaved changes' : `Revision ${document.revision}`}</span></div>
      </>}
    </>}
    <p role="status">{message}</p>
  </section>
}
