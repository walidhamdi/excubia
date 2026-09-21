import { C } from '../constants/colors'
import type { Company } from '../types/domain'

/**
 * Sélecteur de société — SUPER_ADMIN uniquement.
 *
 * Un CLIENT_ADMIN n'a pas de choix à faire : il est verrouillé sur sa société,
 * et App.tsx ne rend simplement pas ce composant pour lui. « Toutes » laisse
 * les vues non filtrées (le serveur renvoie alors toutes les sociétés).
 */
export function CompanySelector({
  companies,
  value,
  onChange,
}: {
  companies: Company[]
  value: string
  onChange: (companyId: string) => void
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ fontSize: 11, color: C.td, fontWeight: 600, letterSpacing: 1 }}>🏭 SOCIÉTÉ</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          background: C.s2,
          border: `1px solid ${value ? C.cy : C.b}`,
          color: value ? C.cy : C.t,
          borderRadius: 8,
          padding: '6px 10px',
          fontSize: 12,
          fontWeight: 600,
          outline: 'none',
          cursor: 'pointer',
          maxWidth: 220,
        }}
      >
        <option value="">Toutes les sociétés</option>
        {companies.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  )
}
