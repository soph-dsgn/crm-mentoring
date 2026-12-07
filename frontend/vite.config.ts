import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        // The pdf.js worker ships as .mjs; nginx serves that as octet-stream, which a module worker refuses.
        assetFileNames: asset => asset.names.some(name => name.endsWith('.mjs')) ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]',
        // Libraries change rarely; separate chunks stay cached in the browser across releases.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react'
          if (/node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/.test(id)) return 'vendor-motion'
          if (/node_modules[\\/](@radix-ui|@floating-ui)[\\/]/.test(id)) return 'vendor-ui'
          if (id.includes('@phosphor-icons')) return 'vendor-icons'
          return undefined
        },
      },
    },
  },
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/migration-sources/**'] },
    proxy: {
      '/api': 'http://127.0.0.1:8000',
    },
  },
})
