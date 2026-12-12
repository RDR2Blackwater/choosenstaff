/// <reference types="vite-plugin-pwa/client" />

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource/dotgothic16/400.css'
import './index.css'
import CloudGate from './CloudGate.tsx'

const updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh: () => window.dispatchEvent(new Event('chosen-staff-update-available')),
})

window.addEventListener('chosen-staff-apply-update', () => void updateServiceWorker(true))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CloudGate />
  </StrictMode>,
)
