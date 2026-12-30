import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { applyTheme, parseTheme } from './theme'
import './styles.css'

// Aplica o tema salvo antes de desenhar, para não piscar o tema padrão.
void window.api.getPref('theme').then((raw) => {
  applyTheme(parseTheme(raw))
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
})
