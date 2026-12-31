import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/',
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
  build: { chunkSizeWarningLimit: 850, assetsInlineLimit: 0 },
  plugins: [
    // The stock loader creates a blob worker at runtime. Ship the same worker as a
    // same-origin file with Three's JS decoder so strict CSP needs no eval or blob workers.
    {
      name: 'static-draco-worker',
      apply: 'build',
      buildStart() {
        const read = (path: string) =>
          readFileSync(new URL(import.meta.resolve('three/addons/' + path)), 'utf8')
        const loader = read('loaders/DRACOLoader.js')
        const worker = loader.match(/function DRACOWorker\(\) \{[\s\S]*?\n\}/)?.[0]
        if (!worker || !loader.includes('this.decoderPending'))
          this.error('Check the installed Three.js Draco worker format')
        const decoder = read('libs/draco/gltf/draco_decoder.js')
        this.emitFile({
          type: 'asset',
          fileName: 'draco-worker.js',
          source: decoder + '\n;(' + worker + ')();',
        })
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'ThirtyThree',
        short_name: 'ThirtyThree',
        description: 'Play local albums and Audius tracks on a vintage 3D turntable.',
        theme_color: '#191511',
        background_color: '#191511',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
          ...[192, 512].map((n) => ({
            src: '/icons/icon-' + n + '.png',
            sizes: n + 'x' + n,
            type: 'image/png',
            purpose: 'any maskable',
          })),
        ],
      },
      workbox: {
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // Leave native media requests to the browser so seeks can cancel and
            // replace range streams without a service-worker response.
            urlPattern: ({ sameOrigin, url, request }) =>
              sameOrigin && /^\/api\//.test(url.pathname) &&
              request.destination !== 'audio' && request.destination !== 'video',
            handler: 'NetworkOnly',
          },
        ],
        globPatterns: ['**/*.{html,js,wasm,css,woff2,glb,svg,png}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
})
