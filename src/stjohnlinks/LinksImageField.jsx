import { useState } from 'react'
import { createPortal } from 'react-dom'
import { AdminMediaManager } from '../components/AdminMediaManager'

export function LinksImageField({ label, value, fallback, onChange, preview = false, hideLabel = false }) {
  const [open, setOpen] = useState(false)
  const image = value || fallback
  const choose = () => setOpen(true)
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
    {open && createPortal(<AdminMediaManager
      currentUrl={value || ''}
      defaultOpen
      displayMode="modal"
      showToggle={false}
      showCurrentUrlActions={false}
      title="Media Library"
      onRequestClose={() => setOpen(false)}
      onSelect={(url) => { onChange(url); setOpen(false) }}
    />, document.body)}
  </div>
}
