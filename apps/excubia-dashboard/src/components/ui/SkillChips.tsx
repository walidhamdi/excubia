import { useMemo, useState } from 'react'
import { C } from '../../constants/colors'

/**
 * Saisie de compétences en chips, avec autocomplétion.
 *
 * Remplace le champ texte « séparé par des virgules » : celui-ci acceptait
 * silencieusement les fautes de frappe, et deux orthographes d'une même
 * compétence devenaient deux compétences distinctes.
 *
 * Le catalogue n'est qu'une SUGGESTION — une valeur libre reste acceptée,
 * sinon une compétence nouvelle exigerait un déploiement.
 */
export function SkillChips({
  selected,
  catalog,
  onChange,
  label = 'Compétences',
}: {
  selected: string[]
  catalog: string[]
  onChange: (skills: string[]) => void
  label?: string
}) {
  const [draft, setDraft] = useState('')

  const suggestions = useMemo(() => {
    const needle = draft.trim().toLowerCase()
    if (!needle) return []
    return catalog
      .filter(s => s.toLowerCase().includes(needle) && !selected.includes(s))
      .slice(0, 6)
  }, [draft, catalog, selected])

  const add = (skill: string) => {
    const value = skill.trim()
    if (!value || selected.includes(value)) { setDraft(''); return }
    onChange([...selected, value])
    setDraft('')
  }

  return (
    <div style={{ marginBottom: 14, position: 'relative' }}>
      <label style={{ display: 'block', fontSize: 12, color: C.td, marginBottom: 4, fontWeight: 500 }}>
        {label}
      </label>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
        {selected.map(s => (
          <span key={s} style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            background: `${C.pu}18`, color: C.pu, border: `1px solid ${C.pu}35`,
            borderRadius: 20, padding: '3px 10px', fontSize: 12,
          }}>
            {s}
            <button
              onClick={() => onChange(selected.filter(x => x !== s))}
              style={{ background: 'none', border: 'none', color: C.pu, cursor: 'pointer', fontSize: 13, lineHeight: 1, padding: 0 }}
              aria-label={`Retirer ${s}`}
            >×</button>
          </span>
        ))}
        {selected.length === 0 && (
          <span style={{ color: C.td, fontSize: 12 }}>Aucune compétence</span>
        )}
      </div>

      <input
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); add(draft) }
          if (e.key === 'Backspace' && !draft && selected.length) onChange(selected.slice(0, -1))
        }}
        placeholder="Taper puis Entrée…"
        style={{
          width: '100%', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 8,
          padding: '8px 12px', color: C.wh, fontSize: 13, outline: 'none',
        }}
      />

      {suggestions.length > 0 && (
        <div style={{
          position: 'absolute', zIndex: 20, left: 0, right: 0, marginTop: 4,
          background: C.s1, border: `1px solid ${C.b}`, borderRadius: 8, overflow: 'hidden',
        }}>
          {suggestions.map(s => (
            <button
              key={s}
              onClick={() => add(s)}
              style={{
                display: 'block', width: '100%', textAlign: 'left', background: 'none',
                border: 'none', color: C.t, padding: '8px 12px', fontSize: 13, cursor: 'pointer',
              }}
            >{s}</button>
          ))}
        </div>
      )}
    </div>
  )
}
