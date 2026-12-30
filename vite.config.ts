import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/',
  build: { chunkSizeWarningLimit: 850 },
  plugins: [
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
        globPatterns: ['**/*.{html,js,wasm,css,woff2,glb,svg,png}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
})
