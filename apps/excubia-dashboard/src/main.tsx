import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import { PasswordConfirmProvider } from './contexts/PasswordConfirmContext'

// BrowserRouter is the outermost data-plane provider: it listens to
// window.history and provides `useLocation`/`useNavigate`/`<Link>` to the
// whole tree. It MUST wrap anything that uses React Router hooks/components,
// which is why it lives here in main.tsx and not deeper in App.tsx.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <PasswordConfirmProvider>
        <App />
      </PasswordConfirmProvider>
    </BrowserRouter>
  </StrictMode>,
)
