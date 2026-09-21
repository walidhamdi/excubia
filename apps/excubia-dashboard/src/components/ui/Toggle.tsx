import { C } from '../../constants/colors'

/**
 * Interrupteur on/off.
 *
 * Un seul contrôle porte l'état courant ET l'action : deux boutons « Démarrer »
 * / « Arrêter » obligent à lire lequel est actif pour savoir où l'on en est,
 * alors qu'un interrupteur montre l'état sans qu'on ait à le déduire.
 *
 * L'élément reste un `<button>` avec `role="switch"` : cliquable au clavier et
 * annoncé correctement, ce qu'une `<div>` stylée ne fait pas.
 */
export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled = false,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label?: string
  hint?: string
  disabled?: boolean
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        style={{
          position: 'relative', width: 42, height: 23, flexShrink: 0,
          borderRadius: 999, cursor: disabled ? 'not-allowed' : 'pointer',
          background: checked ? `${C.gn}33` : C.s2,
          border: `1px solid ${checked ? C.gn : C.b}`,
          opacity: disabled ? 0.45 : 1,
          transition: 'background 0.18s, border-color 0.18s',
          padding: 0,
        }}
      >
        <span
          style={{
            position: 'absolute', top: 2, left: checked ? 21 : 2,
            width: 17, height: 17, borderRadius: '50%',
            background: checked ? C.gn : C.td,
            transition: 'left 0.18s, background 0.18s',
          }}
        />
      </button>
      {(label || hint) && (
        <div style={{ minWidth: 0 }}>
          {label && (
            <div style={{ color: checked ? C.wh : C.td, fontSize: 13, fontWeight: 600 }}>{label}</div>
          )}
          {hint && <div style={{ color: C.td, fontSize: 11, marginTop: 1 }}>{hint}</div>}
        </div>
      )}
    </div>
  )
}
