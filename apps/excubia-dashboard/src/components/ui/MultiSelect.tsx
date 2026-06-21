import { C } from '../../constants/colors'

export const MultiSelect = ({ label, selected, options, onChange }: {
  label: string; selected: string[]; options: { value: string; label: string }[]; onChange: (v: string[]) => void
}) => (
  <div style={{ marginBottom: 14 }}>
    <label style={{ display: 'block', fontSize: 12, color: C.td, marginBottom: 6, fontWeight: 500 }}>{label}</label>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {options.map(o => {
        const isOn = selected.includes(o.value)
        return (
          <button key={o.value} onClick={() => onChange(isOn ? selected.filter(s => s !== o.value) : [...selected, o.value])}
            style={{ padding: '5px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer', border: 'none',
              background: isOn ? C.cy : C.s2, color: isOn ? '#000' : C.td, transition: 'all 0.15s' }}>
            {o.label}
          </button>
        )
      })}
    </div>
  </div>
)
