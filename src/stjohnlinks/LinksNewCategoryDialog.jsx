import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { categoryPageTypeOptions, categoryImage, defaultCategories } from './categoryConfig'
import { CategoryDirectory } from './CategoryDirectory'

export function LinksNewCategoryDialog({ onCreate, onClose }) {
  const dialog = useRef(null)
  const [name, setName] = useState('')
  const [layout, setLayout] = useState('')
  const [error, setError] = useState('')
  const template = defaultCategories.find((item) => item.id === layout)
  const image = categoryImage(template)
  const pageType = categoryPageTypeOptions.find((item) => item.id === layout)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  function submit(event) {
    event.preventDefault()
    const label = name.trim()
    if (!pageType) { setError('Choose a page type.'); return }
    if (!/^[a-z]/.test(label.toLowerCase().replace(/[^a-z0-9]+/g, '-'))) {
      setError('Start the category name with a letter.')
      return
    }
    onCreate({label, listingLayout: layout})
  }
  return createPortal(<dialog ref={dialog} className="links-category-dialog" aria-labelledby="links-new-category-title" onCancel={onClose}>
    <form onSubmit={submit}>
      <h2 id="links-new-category-title">New category</h2>
      <label>Category name<input aria-label="Category name" autoFocus required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>Page type<select aria-label="Page type" required value={layout} onChange={(event) => setLayout(event.target.value)}><option value="" disabled>Choose a page type</option>{categoryPageTypeOptions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      {pageType && <p className="links-category-dialog-note">{pageType.description}</p>}
      {pageType && <div className="links-new-listing-preview" aria-label="Page type preview">
        <CategoryDirectory category={layout} entries={[{id: 'preview', title: name.trim() || 'Example listing', description: 'A short description of this listing.', location: 'St. John', phones: ['340-555-0100'], imageUrl: image?.src || '', url: ''}]} status="ready" />
      </div>}
      <p className="links-category-dialog-note">Used by every listing inside this category. The preview uses example content.</p>
      {error && <p role="alert">{error}</p>}
      <div className="links-category-dialog-actions"><button type="button" onClick={onClose}>Cancel</button><button type="submit" disabled={!pageType || !name.trim()}>Create category</button></div>
    </form>
  </dialog>, document.body)
}
