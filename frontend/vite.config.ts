import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'

/**
 * The shipped package carries no node_modules, so Vite is a development-time
 * build only: `scripts/build.mjs` runs this when frontend/node_modules exists
 * and otherwise reuses the committed web/ artifacts. Output names are
 * deterministic (no content hashes) because lib/standalone-server.js serves
 * web/ through an explicit STATIC_FILES whitelist.
 */
export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    outDir: fileURLToPath(new URL('../web', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Single chunk: lib/standalone-server.js serves web/ through an
        // explicit STATIC_FILES whitelist, so the asset list must stay small.
        inlineDynamicImports: true,
        entryFileNames: 'assets/app.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: asset => {
          const name = asset.names?.[0] ?? 'asset'
          return /\.css$/i.test(name) ? 'assets/app.[ext]' : 'assets/[name].[ext]'
        },
      },
    },
  },
  server: {
    proxy: { '/api': 'http://127.0.0.1:38651' },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
  },
})