import { useEffect, useRef, useState } from 'react'
import { linksMediaRequest } from './api'
import { inferImageContentType, readFileAsBase64, MAX_ADMIN_MEDIA_UPLOAD_BYTES } from '../lib/adminMediaApi'

export function LinksImageField({ label, value, fallback, onChange, preview = false, hideLabel = false }) {
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const dialog = useRef(null)
  useEffect(() => {
    if (!open) return
    let cancelled = false
    dialog.current.showModal()
    linksMediaRequest().then((data) => { if (!cancelled) setEntries(data.entries || []) }).catch((error) => { if (!cancelled) setMessage(error.message) }).finally(() => { if (!cancelled) setBusy(false) })
    return () => { cancelled = true }
  }, [open])
  async function upload(file) {
    if (!file) return
    setBusy(true); setMessage('')
    try {
      const contentType = inferImageContentType(file)
      if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'image/avif'].includes(contentType)) throw new Error('Choose a supported image file.')
      if (file.size > MAX_ADMIN_MEDIA_UPLOAD_BYTES) throw new Error('Choose an image smaller than 6 MB.')
      const dataBase64 = await readFileAsBase64(file)
      const result = await linksMediaRequest('/upload', {fileName: file.name, contentType, dataBase64, title: file.name, alt: ''})
      onChange(result.media.managedUrl); setOpen(false)
    } catch (error) { setMessage(error.message) } finally { setBusy(false) }
  }
  const image = value || fallback
  const choose = () => { setBusy(true); setMessage(''); setOpen(true) }
  return <div className={`links-image-field${preview ? ' links-image-field--preview' : ''}`}>
    {preview ? <>
      <button aria-label={`Choose ${label.toLowerCase()}`} className="links-image-preview-button" type="button" onClick={choose}>
        {image ? <img src={image} alt="" /> : <span>Choose image</span>}
      </button>
      {value && <button className="links-image-use-default" type="button" onClick={() => onChange('')}>Use default</button>}
    </> : <>{!hideLabel && <strong>{label}</strong>}
      {image && <img src={image} alt={label} />}
      <div><button aria-label={`Choose ${label.toLowerCase()}`} title={label} type="button" onClick={choose}>{hideLabel ? 'Choose image' : `Choose ${label.toLowerCase()}`}</button>{value && <button type="button" onClick={() => onChange('')}>Use default image</button>}</div>
    </>}
    {open && <dialog ref={dialog} className="links-media-dialog" onCancel={(event) => { if (busy) event.preventDefault(); else setOpen(false) }} aria-label={`${label} library`}>
      <h2>St. John Links media</h2><p>Only the Links editor can use this folder.</p>
      <button type="button" disabled={busy} onClick={() => setOpen(false)}>Close media library</button>
      <label>Upload Links image<input type="file" accept="image/*" disabled={busy} onChange={(event) => upload(event.target.files[0])} /></label>
      <p role="status">{busy ? 'Loading image library?' : message}</p>
      <div className="links-media-grid">{entries.map((entry) => <button type="button" key={entry.mediaId || entry.id} aria-label={entry.title || entry.fileName || entry.alt || 'Choose library image'} disabled={busy} onClick={() => { onChange(entry.managedUrl); setOpen(false) }}><img src={entry.managedUrl} alt={entry.alt || entry.title || entry.fileName || 'Library image'} /><span>{entry.title || entry.fileName}</span></button>)}</div>
      {!busy && !entries.length && !message && <p>No images yet. Upload an image to create and populate the Links folder.</p>}
    </dialog>}
  </div>
}
