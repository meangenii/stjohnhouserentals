async function loadCurrentSiteShell() {
  const response = await fetch('/index.html', { cache: 'no-store' })

  if (!response.ok) {
    throw new Error(`Unable to load the current site shell (${response.status}).`)
  }

  const shellHtml = await response.text()
  const shellDocument = new DOMParser().parseFromString(shellHtml, 'text/html')
  const assetStyles = [...shellDocument.querySelectorAll('link[rel="stylesheet"][href^="/assets/"]')]
  const assetScripts = [...shellDocument.querySelectorAll('script[type="module"][src^="/assets/"]')]

  assetStyles.forEach((style) => document.head.append(style.cloneNode(true)))

  if (assetScripts.length === 0) {
    throw new Error('The current site shell does not include an application entry point.')
  }

  assetScripts.forEach((script) => {
    const currentScript = document.createElement('script')
    currentScript.type = 'module'
    currentScript.src = script.getAttribute('src')
    currentScript.crossOrigin = script.crossOrigin || 'anonymous'
    document.head.append(currentScript)
  })
}

loadCurrentSiteShell().catch((error) => {
  console.error('Unable to start the site.', error)
  const root = document.querySelector('#root')

  if (root) {
    root.innerHTML = '<main><h1>Site temporarily unavailable</h1><p>Please refresh the page to try again.</p></main>'
  }
})
