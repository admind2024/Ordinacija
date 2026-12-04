import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// Brend se bira pri buildu: VITE_KLINIKA=moa (podrazumijevano) ili doran. Vidi src/lib/brend.ts.
const BRENDOVI = {
  moa: {
    naziv: 'Ministry of Aesthetics',
    kratki: 'MOA',
    favicon: '/favicon.png',
    ikone: '/icons',
    tema: '#2BA5A5',
  },
  doran: {
    naziv: 'Doran Clinic',
    kratki: 'Doran',
    favicon: '/doran/favicon.png',
    ikone: '/doran/icons',
    tema: '#1F2937',
  },
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const b = BRENDOVI[(env.VITE_KLINIKA || process.env.VITE_KLINIKA) === 'doran' ? 'doran' : 'moa']
  return {
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'brend-html',
      transformIndexHtml: (html: string) => html
        .replaceAll('%BREND_NAZIV%', b.naziv)
        .replaceAll('%BREND_KRATKI%', b.kratki)
        .replaceAll('%BREND_FAVICON%', b.favicon)
        .replaceAll('%BREND_IKONE%', b.ikone)
        .replaceAll('%BREND_TEMA%', b.tema),
    },
    VitePWA({
      registerType: 'autoUpdate',
      selfDestroying: false,
      includeAssets: ['favicon.png', 'logo.png', 'icons/*.png', 'doran/*', 'doran/icons/*.png'],
      manifest: {
        name: b.naziv,
        short_name: b.kratki,
        description: `${b.naziv} — sistem za upravljanje terminima i pacijentima`,
        theme_color: b.tema,
        background_color: '#F7FAFA',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: `${b.ikone}/icon-192x192.png`,
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: `${b.ikone}/icon-512x512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Od fonta se unaprijed cuvaju samo latinicni skupovi (sa nasim slovima); ostali se ne koriste.
        globPatterns: ['**/*.{js,css,html,ico,png,svg}', 'assets/inter-latin-*.woff2'],
        // NE cache-uj Supabase API/auth/storage/realtime — potpuno propusti kroz mrezu.
        // Prethodni NetworkFirst bez timeout-a je blokirao ucitavanje kad je mreza spora
        // i bacao `no-response` kad je cache bio prazan ili je URL bio u query param-ima.
        navigateFallbackDenylist: [/^\/api\//, /supabase\.co/, /^\/anketa\//],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
            handler: 'NetworkOnly',
            method: 'GET',
          },
          {
            // Slike iz Supabase Storage-a — kratak cache za performanse
            urlPattern: /^https:\/\/.*\.supabase\.co\/storage\/v1\/object\/public\/.*\.(png|jpg|jpeg|webp|svg)$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'supabase-public-images',
              expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 7 }, // 7 dana
            },
          },
          {
            // Google Fonts — long cache
            urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 }, // 1 godina
            },
          },
        ],
        // Nemoj precache-ovati veoma velike chunk-ove — prebrzi rast cache-a
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': '/src',
    },
  },
  }
})
