import { C } from '../../constants/colors'

/**
 * Bandeau signalant qu'une fonction n'est pas encore branchée.
 *
 * Existe pour une raison précise : le garde-fou « jamais de fausses données ».
 * Une action sans backend réel doit le DIRE, pas simuler un succès — un
 * graphique plausible mais inventé est plus nuisible qu'un refus clair.
 */
export function StubNotice({ title, detail }: { title: string; detail: string }) {
  return (
    <div style={{
      background: `${C.am}10`, border: `1px solid ${C.am}40`, borderRadius: 10,
      padding: 14, marginBottom: 14,
    }}>
      <div style={{ color: C.am, fontSize: 13, fontWeight: 700, marginBottom: 4 }}>🚧 {title}</div>
      <div style={{ color: C.t, fontSize: 12, lineHeight: 1.5 }}>{detail}</div>
    </div>
  )
}
