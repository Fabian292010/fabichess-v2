import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
// Oswald 700, el peso que usa `.titulo` (M-5): empaquetada en el
// build, sin fetch en runtime. Los fallbacks quedan en `--font-titulo`.
import '@fontsource/oswald/700.css'

const raiz = document.getElementById('root')
if (!raiz) throw new Error('Falta el elemento #root en index.html')
createRoot(raiz).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
