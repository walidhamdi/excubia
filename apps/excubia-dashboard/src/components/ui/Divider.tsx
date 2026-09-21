import { C } from '../../constants/colors'

/**
 * Séparateur de section, avec titre optionnel.
 *
 * Remplace les onglets sur une page de réglages : des onglets cachent ce qu'on
 * n'a pas ouvert, et un réglage qu'on ignore est un réglage qu'on ne vérifie
 * pas. Tout reste sur une page, la lecture verticale montre l'ensemble.
 */
export function Divider({ title, hint }: { title?: string; hint?: string }) {
  if (!title) {
    return <div style={{ height: 1, background: C.b, margin: '28px 0' }} />
  }
  return (
    <div style={{ margin: '32px 0 16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ color: C.cy, fontSize: 13, fontWeight: 700, letterSpacing: 0.4, whiteSpace: 'nowrap' }}>
          {title}
        </span>
        <span style={{ flex: 1, height: 1, background: C.b }} />
      </div>
      {hint && (
        <div style={{ color: C.td, fontSize: 12, marginTop: 8, lineHeight: 1.6, maxWidth: 720 }}>{hint}</div>
      )}
    </div>
  )
}
