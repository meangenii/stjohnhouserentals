import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config.js'
import { linksStylesPlugin } from './scripts/vite-links-styles.mjs'

export default defineConfig((environment) => mergeConfig(base(environment), {
  plugins: [linksStylesPlugin()],
  root: 'sites/stjohnlinks',
  envDir: '../..',
  publicDir: false,
  build: { outDir: '../../dist-stjohnlinks', emptyOutDir: true },
  server: { port: 5174, fs: { allow: ['../..'] } },
}))
