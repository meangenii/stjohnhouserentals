import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'

const stylesheetPath = fileURLToPath(new URL('../src/stjohnlinks/links.css', import.meta.url))

// Windows sync clients and editors can briefly hold this file exclusively.
// Retry only a busy-file error; preserve every other Vite error and its overlay.
export function linksStylesPlugin(read = readFile) {
  return {
    name: 'stjohnlinks-transient-styles-lock',
    apply: 'serve',
    enforce: 'pre',
    async load(id) {
      if (normalizePath(id) !== normalizePath(stylesheetPath)) return null
      this.addWatchFile?.(stylesheetPath)
      for (let attempt = 0; ; attempt++) {
        try {
          return await read(stylesheetPath, 'utf8')
        } catch (error) {
          if (error.code !== 'EBUSY' || attempt >= 5) throw error
          await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt))
        }
      }
    },
  }
}
