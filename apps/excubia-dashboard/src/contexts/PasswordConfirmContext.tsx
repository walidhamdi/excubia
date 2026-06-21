import React, { useState } from 'react'
import { API } from '../config'
import { C } from '../constants/colors'
import { Btn } from '../components/ui/Btn'

const PasswordConfirmContext = React.createContext<{
  askPassword: (title: string, message: string, action: () => Promise<void>) => void
}>({ askPassword: () => {} })

export function PasswordConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ open: boolean; title: string; message: string; action: null | (() => Promise<void>) }>({
    open: false, title: '', message: '', action: null
  })

  const askPassword = (title: string, message: string, action: () => Promise<void>) => {
    setState({ open: true, title, message, action })
  }

  const verifyPassword = async (password: string): Promise<boolean> => {
    try {
      const token = localStorage.getItem('excubia_token')
      const r = await fetch(`${API}/auth/verify-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ password }),
      })
      const d = await r.json()
      return d.valid === true
    } catch { return false }
  }

  const onConfirm = async (password: string): Promise<boolean> => {
    const valid = await verifyPassword(password)
    if (valid && state.action) {
      await state.action()
    }
    return valid
  }

  return (
    <PasswordConfirmContext.Provider value={{ askPassword }}>
      {children}
      <PasswordConfirmModal
        open={state.open}
        title={state.title}
        message={state.message}
        onClose={() => setState({ open: false, title: '', message: '', action: null })}
        onConfirm={onConfirm}
      />
    </PasswordConfirmContext.Provider>
  )
}

export function useConfirmPassword() {
  return React.useContext(PasswordConfirmContext)
}

function PasswordConfirmModal({ open, title, message, onClose, onConfirm }: {
  open: boolean; title: string; message: string;
  onClose: () => void; onConfirm: (password: string) => Promise<boolean>;
}) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleConfirm = async () => {
    if (!password) { setError('Mot de passe requis'); return }
    setLoading(true)
    setError('')
    try {
      const ok = await onConfirm(password)
      if (ok) {
        setPassword('')
        onClose()
      } else {
        setError('Mot de passe incorrect')
      }
    } catch (_e) {
      setError('Erreur de vérification')
    }
    setLoading(false)
  }

  if (!open) return null

  return (
    <div
      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,.85)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={() => { setPassword(''); setError(''); onClose() }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{ background: C.s1, border: `1px solid ${C.rd}40`, borderRadius: 14, width: 420, maxWidth: '90vw', padding: 24, boxShadow: `0 20px 60px rgba(239,68,68,0.2)` }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ color: C.wh, fontSize: 16, fontWeight: 700 }}>{title}</div>
          <button onClick={() => { setPassword(''); setError(''); onClose() }} style={{ background: 'none', border: 'none', color: C.td, cursor: 'pointer', fontSize: 18 }}>✕</button>
        </div>
        <div style={{ background: C.rd + '20', border: `1px solid ${C.rd}40`, borderRadius: 8, padding: 12, marginBottom: 16 }}>
          <div style={{ color: C.rd, fontSize: 13, fontWeight: 600, marginBottom: 4 }}>⚠️ Action sensible</div>
          <div style={{ color: C.t, fontSize: 12 }}>{message}</div>
        </div>
        <label style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>🔐 MOT DE PASSE ADMIN</label>
        <input
          type="password"
          value={password}
          onChange={e => { setPassword(e.target.value); setError('') }}
          onKeyDown={e => e.key === 'Enter' && handleConfirm()}
          placeholder="Votre mot de passe"
          autoFocus
          style={{ width: '100%', padding: '10px 14px', background: C.s2, border: `1px solid ${error ? C.rd : C.b}`, borderRadius: 6, color: C.wh, fontSize: 14, marginTop: 6, boxSizing: 'border-box' }}
        />
        {error && <div style={{ color: C.rd, fontSize: 12, marginTop: 6 }}>❌ {error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <Btn onClick={() => { setPassword(''); setError(''); onClose() }} color={C.td} variant="outline" disabled={loading}>Annuler</Btn>
          <Btn onClick={handleConfirm} color={C.rd} disabled={loading || !password}>{loading ? 'Vérification...' : '🔓 Confirmer'}</Btn>
        </div>
      </div>
    </div>
  )
}
