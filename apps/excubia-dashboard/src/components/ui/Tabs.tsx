import type { ReactNode } from 'react'
import { C } from '../../constants/colors'

export type Tab = { id: string; label: string; badge?: number }

/**
 * Barre d'onglets.
 *
 * L'onglet actif est piloté par le parent : le panneau Config d'une machine
 * doit pouvoir ouvrir directement sur « Jetson » depuis un lien externe, ce
 * qu'un état interne au composant rendrait impossible.
 */
export function Tabs({
  tabs,
  active,
  onChange,
  children,
}: {
  tabs: Tab[]
  active: string
  onChange: (id: string) => void
  children: ReactNode
}) {
  return (
    <div>
      <div style={{ display: 'flex', gap: 4, borderBottom: `1px solid ${C.b}`, marginBottom: 16, overflowX: 'auto' }}>
        {tabs.map(t => {
          const on = t.id === active
          return (
            <button
              key={t.id}
              onClick={() => onChange(t.id)}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                padding: '10px 14px', fontSize: 13, whiteSpace: 'nowrap',
                color: on ? C.cy : C.td, fontWeight: on ? 700 : 500,
                borderBottom: `2px solid ${on ? C.cy : 'transparent'}`,
                marginBottom: -1,
              }}
            >
              {t.label}
              {t.badge !== undefined && t.badge > 0 && (
                <span style={{ marginLeft: 6, background: `${C.cy}20`, color: C.cy, borderRadius: 10, padding: '1px 7px', fontSize: 11 }}>
                  {t.badge}
                </span>
              )}
            </button>
          )
        })}
      </div>
      {children}
    </div>
  )
}
