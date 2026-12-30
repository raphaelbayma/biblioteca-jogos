import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

// Entradas padrão do electron-vite:
//   main     -> src/main/index.ts
//   preload  -> src/preload/index.ts
//   renderer -> src/renderer/index.html
export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react()]
  }
})
