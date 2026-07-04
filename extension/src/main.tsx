import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './main.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <main className="text-foreground bg-background min-h-screen">
      <App />
    </main>
  </StrictMode>,
)
