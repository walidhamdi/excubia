export const Badge = ({ text, color }: { text: string; color: string }) => (
  <span style={{ background: `${color}15`, color, padding: '3px 10px', borderRadius: 20, fontSize: 10, fontWeight: 700, letterSpacing: 0.5, border: `1px solid ${color}25`, textShadow: `0 0 10px ${color}30` }}>{text}</span>
)
