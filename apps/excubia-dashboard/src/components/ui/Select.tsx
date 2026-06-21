import { C } from '../../constants/colors'

export const Select = ({ label, value, onChange, options, required }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; required?: boolean
}) => (
  <div style={{ marginBottom: 14 }}>
    <label style={{ display: 'block', fontSize: 12, color: C.td, marginBottom: 4, fontWeight: 500 }}>
      {label} {required && <span style={{ color: C.rd }}>*</span>}
    </label>
    <select value={value} onChange={e => onChange(e.target.value)}
      style={{ width: '100%', padding: '8px 12px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 13, fontFamily: 'inherit', outline: 'none' }}>
      <option value="">-- Sélectionner --</option>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </div>
)
