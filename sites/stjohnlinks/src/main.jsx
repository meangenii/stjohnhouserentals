import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import LinksApp from '../../../src/stjohnlinks/LinksApp.jsx'
import '../../../src/stjohnlinks/links.css'
import '../../../src/stjohnlinks/homepageCard.css'

createRoot(document.getElementById('root')).render(<StrictMode><LinksApp /></StrictMode>)
