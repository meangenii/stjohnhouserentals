import assert from 'node:assert/strict'
import react from '@vitejs/plugin-react'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const fixturePath = '/__activities-map-test'
const fixtureModule = 'virtual:activities-map-test'
const server = await createServer({
  configFile: false,
  envFile: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'activities-map-fixture',
      resolveId(id) {
        if (id === fixtureModule) return `\0${fixtureModule}`
      },
      load(id) {
        if (id !== `\0${fixtureModule}`) return
        return `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from '/src/lib/router.jsx'
import { SiteContentPreviewContext } from '/src/lib/siteContentPreview.jsx'
import { LocalAttractionsPage } from '/src/pages/LocalAttractionsPage.jsx'
import '/src/index.css'
const page={hero:{image:{},title:'Activities',tagline:''},intro:{title:'Beaches',paragraphs:[]},map:{image:{kind:'image',url:'/images/ferries/red-hook.png',alt:'Island map'},action:{label:'View Full Map'}},dining:{title:'Restaurants',sections:[]}}
createRoot(document.getElementById('root')).render(React.createElement(BrowserRouter,null,React.createElement(SiteContentPreviewContext.Provider,{value:{pages:{localAttractions:page}}},React.createElement(LocalAttractionsPage))))
        `
      },
      configureServer(devServer) {
        devServer.middlewares.use(fixturePath, async (_request, response) => {
          response.setHeader('Content-Type', 'text/html')
          response.end(await devServer.transformIndexHtml(fixturePath,
            `<!doctype html><div id="root"></div><script type="module" src="/@id/__x00__${fixtureModule}"></script>`))
        })
      },
    },
    react({ fastRefresh: false }),
  ],
  optimizeDeps: { include: ['react', 'react-dom/client'] },
  server: { host: '127.0.0.1', port: 0 },
})


let browser
try {
 await server.listen()
 browser=await chromium.launch({headless:true})
 const page=await browser.newPage()
 await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort())
 await page.goto('http://127.0.0.1:'+server.httpServer.address().port+fixturePath)
 const trigger=page.getByRole('button',{name:'View Full Map'})
 const pills=page.getByRole('navigation',{name:'Jump to section'})
 assert.deepEqual(await pills.getByRole('link').allTextContents(),['Restaurants','Beaches'])
 assert.equal(await pills.getByRole('link',{name:'Restaurants',exact:true}).getAttribute('href'),'#dining-guide')
 assert.equal(await pills.getByRole('link',{name:'Beaches',exact:true}).getAttribute('href'),'#island-map')
 await trigger.click()
 assert.equal(await page.locator('dialog').evaluate(d=>d.open),true)
 assert.equal(await page.evaluate(()=>document.body.style.overflow),'hidden')
 await page.keyboard.press('Escape')
 assert.equal(await page.locator('dialog').evaluate(d=>d.open),false)
 await trigger.click()
 await page.getByRole('button',{name:'Close full map'}).click()
 assert.equal(await page.locator('dialog').evaluate(d=>d.open),false)
 assert.equal(await trigger.evaluate(e=>e===document.activeElement),true)
 assert.deepEqual(await page.locator('.local-attractions-page > section[id]').evaluateAll(es=>es.map(e=>e.id)),['dining-guide','island-map'])
 console.log('Activities map overlay, dismissal, focus return, and section order passed.')
} finally {await browser?.close();await server.close()}
