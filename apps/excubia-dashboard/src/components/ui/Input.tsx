import { C } from '../../constants/colors'

export const Input = ({ label, value, onChange, type = 'text', placeholder, required }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; required?: boolean
}) => (
  <div style={{ marginBottom: 14 }}>
    <label style={{ display: 'block', fontSize: 12, color: C.td, marginBottom: 4, fontWeight: 500 }}>
      {label} {required && <span style={{ color: C.rd }}>*</span>}
    </label>
    <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
      style={{ width: '100%', padding: '8px 12px', background: C.s2, border: `1px solid ${C.b}`, borderRadius: 6, color: C.wh, fontSize: 13, fontFamily: 'inherit', outline: 'none' }} />
  </div>
)
