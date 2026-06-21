import { C } from '../../constants/colors'

export const EmptyState = ({ icon, text }: { icon: string; text: string }) => (
  <div style={{ textAlign: 'center', padding: 40, color: C.td }}>
    <div style={{ fontSize: 32, marginBottom: 8 }}>{icon}</div>
    <div style={{ fontSize: 14 }}>{text}</div>
  </div>
)
